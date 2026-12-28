"""Deployment preflight shared by API, migration entrypoint and workers."""
import os
from urllib.parse import urlsplit

from cryptography.fernet import Fernet
from sqlalchemy.engine import make_url


def capture_mail():
    origin = urlsplit(os.getenv("FRONTEND_URL", ""))
    return (os.getenv("CAREERLENS_ENV") == "staging" and
            os.getenv("STAGING_CAPTURE") == "1" and origin.hostname in {"localhost", "127.0.0.1"})


def validate():
    env = os.getenv("CAREERLENS_ENV", "development")
    if env not in {"development", "staging", "production"}:
        raise RuntimeError("Invalid CAREERLENS_ENV")
    if env == "development":
        return
    from app.services.email_service import frontend_origin
    from app.services.usage import validate_settings

    validate_settings()
    for key in ("JWT_SECRET", "TASK_QUEUE_KEY", "DATABASE_URL", "FRONTEND_URL"):
        if not os.getenv(key, "").strip():
            raise RuntimeError(f"Missing {key}")
    if len(os.environ["JWT_SECRET"].strip()) < 32 or os.environ["JWT_SECRET"] == os.environ["TASK_QUEUE_KEY"]:
        raise RuntimeError("Use independent strong authentication and task keys")
    Fernet(os.environ["TASK_QUEUE_KEY"].encode())
    if make_url(os.environ["DATABASE_URL"]).get_backend_name() != "postgresql":
        raise RuntimeError("PostgreSQL required")
    origin = frontend_origin()
    if os.getenv("CORS_ALLOW_ORIGINS") != origin or urlsplit(origin).password:
        raise RuntimeError("CORS_ALLOW_ORIGINS must match the HTTPS frontend origin")
    if os.getenv("STAGING_CAPTURE") == "1" and not capture_mail():
        raise RuntimeError("Mail capture is restricted to loopback staging")
    if not capture_mail():
        if not 1 <= int(os.getenv("SMTP_PORT") or 587) <= 65535:
            raise RuntimeError("Invalid SMTP port")
        if os.getenv("DOCUMENT_STORAGE", "cloudinary") != "cloudinary" or not all(
            os.getenv("CLOUDINARY_" + key) for key in ("CLOUD_NAME", "API_KEY", "API_SECRET")
        ):
            raise RuntimeError("Configure private Cloudinary storage")
    if os.getenv("PISTON_URL"):
        runner = urlsplit(os.environ["PISTON_URL"])
        if (runner.scheme != "https" or not runner.hostname or runner.username or runner.query or
                runner.fragment or runner.hostname == urlsplit(origin).hostname or
                len(os.getenv("PISTON_TOKEN", "")) < 32):
            raise RuntimeError("Configure a separate HTTPS runner and PISTON_TOKEN")


if __name__ == "__main__":
    from dotenv import load_dotenv
    load_dotenv()
    validate()
