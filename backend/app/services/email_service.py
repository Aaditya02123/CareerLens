"""Transactional email transport. Never log message bodies or action URLs."""
import os
import smtplib
import ssl
from email.message import EmailMessage
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from uuid import uuid4

from app.core.runtime import capture_mail


DEV_MAILBOX = Path(os.getenv("MAIL_DIRECTORY") or Path(__file__).resolve().parents[2] / "storage" / "mail")


class DeliveryError(RuntimeError):
    pass


def deliver(recipient: str, subject: str, text: str) -> None:
    dev = os.getenv("CAREERLENS_ENV", "development") == "development"
    host = os.getenv("SMTP_HOST", "").strip()
    sender = os.getenv("MAIL_FROM") or ("dev@localhost" if dev else "")
    if not sender or not (dev or host or capture_mail()):
        raise DeliveryError("Email delivery is not configured.")
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = sender, recipient, subject
    message.set_content(text)
    try:
        if capture_mail() or (not host and dev):
            # Local-only development mailbox. Never mounted by FastAPI.
            folder = DEV_MAILBOX
            folder.mkdir(exist_ok=True, parents=True, mode=0o700)
            with (folder / (uuid4().hex + ".eml")).open("xb") as file:
                file.write(message.as_bytes())
            return
        context = ssl.create_default_context()
        port = int(os.getenv("SMTP_PORT") or 587)
        transport = smtplib.SMTP_SSL if port == 465 else smtplib.SMTP
        with transport(host, port, timeout=10, **({"context": context} if port == 465 else {})) as server:
            if port != 465:
                server.starttls(context=context)
            if os.getenv("SMTP_USERNAME"):
                server.login(os.environ["SMTP_USERNAME"], os.getenv("SMTP_PASSWORD", ""))
            server.send_message(message)
    except (OSError, ValueError, smtplib.SMTPException):
        raise DeliveryError("Email delivery is temporarily unavailable.") from None


def frontend_origin():
    if not capture_mail() and os.getenv("CAREERLENS_ENV", "development") != "development" and not (
            os.getenv("SMTP_HOST", "").strip() and os.getenv("MAIL_FROM", "").strip()):
        raise DeliveryError("Email delivery is not configured.")
    origin = os.getenv("FRONTEND_URL", "http://127.0.0.1:5173").rstrip("/")
    parsed = urlsplit(origin)
    if (parsed.scheme != "https" and not (parsed.scheme == "http" and
            parsed.hostname in {"localhost", "127.0.0.1"} and
            os.getenv("CAREERLENS_ENV", "development") == "development")):
        raise DeliveryError("Set a secure frontend URL.")
    if not parsed.hostname or parsed.username or parsed.query or parsed.fragment or parsed.path:
        raise DeliveryError("Use a frontend origin without a path.")
    return origin


def send_action(email, purpose, token):
    origin = frontend_origin()
    title = {"verify": "Verify your email", "reset": "Reset your password",
             "reactivate": "Reactivate your account"}[purpose]
    link = origin + "/account#" + urlencode({"action": purpose, "token": token})
    deliver(email, title + " | CareerLens",
            f"{title} using the link below. It expires in 15 minutes and can be used once.\n\n"
            f"{link}\n\nIf you did not request this, ignore this message. Never share this link.")
