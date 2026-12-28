"""Create a new private Compose environment. Never overwrite credentials."""
import argparse
import base64
import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit

parser = argparse.ArgumentParser()
parser.add_argument("environment", choices=["development", "staging", "production"])
parser.add_argument("--output", type=Path, help="Optional private output file")
parser.add_argument("--origin", help="Public HTTPS origin for an externally hosted environment")
args = parser.parse_args()
env = args.environment
public = args.origin
if env == "production" and not public:
    parser.error("Production needs --origin https://your-host")
if env == "development" and public:
    parser.error("Development is loopback only")
if public:
    site = urlsplit(public)
    if (site.scheme != "https" or not site.hostname or site.netloc != site.hostname
            or site.path or site.query or site.fragment or site.hostname in {"localhost", "127.0.0.1"}):
        parser.error("Use an HTTPS origin with a public DNS name only")
origin = public or ("https://localhost:8443" if env == "staging" else "http://localhost:8080")
target = args.output or Path(__file__).resolve().parent / (".env." + env)
values = {
    "COMPOSE_PROJECT_NAME": "careerlens-" + env,
    "CAREERLENS_ENV": env, "IMAGE_TAG": env, "FRONTEND_URL": origin,
    "CORS_ALLOW_ORIGINS": origin, "SITE_ADDRESS": origin if not public else site.hostname,
    "HTTP_PORT": "80:80" if public else ("127.0.0.1:8080:8080" if env == "development" else "127.0.0.1:8443:8443"),
    "STAGING_CAPTURE": int(env == "staging" and not public),
    "DOCUMENT_STORAGE": "cloudinary" if public else "local",
    "JWT_SECRET": secrets.token_hex(48),
    "TASK_QUEUE_KEY": base64.urlsafe_b64encode(secrets.token_bytes(32)).decode(),
    "APP_PASSWORD": secrets.token_hex(32), "POSTGRES_PASSWORD": secrets.token_hex(32),
    "REDIS_PASSWORD": secrets.token_hex(32), "TASK_WORKERS": 2, "OLLAMA_ENABLED": "false",
    "MAIL_FROM": "" if public else "test@localhost", "SMTP_HOST": "", "SMTP_PORT": 587,
    "CLOUDINARY_CLOUD_NAME": "", "CLOUDINARY_API_KEY": "", "CLOUDINARY_API_SECRET": "",
    "USAGE_ADMIN_IDS": "", "PLATFORM_ADMIN_IDS": "", "LLM_PROVIDER": "auto",
}
with os.fdopen(os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as file:
    for key, value in values.items():
        file.write(f"{key}={value}\n")
print(f"Created {target.name}. Keep this file private.")
