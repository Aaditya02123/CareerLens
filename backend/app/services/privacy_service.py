"""Consent is opt-in, time limited and checked at the point of external transfer."""
from contextvars import ContextVar
from urllib.error import URLError
from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from app.core.outbound import open_provider
from app.models.privacy import Privacy
from app.models.auth import LoginSession
from app.repositories.auth_repository import active, current_time, locked_user

identity = ContextVar("privacy_identity", default=None)


def preferences(db, uid):
    row = db.get(Privacy, uid, populate_existing=True)
    valid = bool(row and row.expires > current_time())
    return dict(external_ai=valid and row.external_ai, repository_ai=valid and row.repository_ai,
                audio=valid and row.audio, expires=row.expires if row else None,
                updated=row.updated if row else None, retention_days=row.retention_days if row else 0)


def update(db, uid, values):
    locked_user(db, uid=uid)
    now = current_time()
    db.merge(Privacy(user_id=uid, updated=now, expires=now + 90 * 86400, **values))
    db.commit()
    return preferences(db, uid)


def permitted(db, uid, *categories):
    policy = preferences(db, uid)
    return all(policy[category] for category in categories)


class ConsentDenied(URLError):
    """Do not count missing consent as a provider outage."""


def open_model(req, timeout):
    parsed = urlsplit(req.full_url)
    if parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
        principal = identity.get()
        denied = ConsentDenied("External model processing requires privacy consent.")
        if not principal or principal[2] is None or parsed.scheme != "https":
            raise denied
        uid, sid, engine, mixed = principal
        scopes = ("external_ai", "repository_ai") if mixed else ("external_ai",)
        with Session(engine) as db:
            login = db.get(LoginSession, sid)
            if (not active(login, current_time()) or login.user_id != uid or
                    not permitted(db, uid, *scopes)):
                raise denied
    return open_provider(req, timeout=timeout)
