import logging
import secrets
from pathlib import Path

from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError

from app.core.security import create_access_token, hash_password, verify_password
from app.models.auth import LoginSession, RefreshToken, EmailAction
from app.models.user import User, UserResponse
from app.repositories import auth_repository as repo
from app.services import email_service, github_oauth, resume_service

logger = logging.getLogger(__name__)
DUMMY = hash_password(secrets.token_urlsafe(36))
NOTICE = {"message": "If your address is eligible, a link will arrive shortly. It expires in 15 minutes."}


class AuthError(Exception):
    def __init__(self, status, message, retry=None):
        self.status = status
        self.message = message
        self.retry = retry


def throttle(db, group, key, maximum):
    retry = repo.limit(db, group, key, maximum)
    if retry:
        raise AuthError(429, "Too many attempts. Try again in a few minutes.", retry)


def check_delivery():
    try:
        email_service.frontend_origin()
    except (ValueError, email_service.DeliveryError):
        raise AuthError(503, "Email delivery is unavailable. Please retry later.") from None


def send_link(address, purpose, token):
    try:
        email_service.send_action(address, purpose, token)
    except (ValueError, email_service.DeliveryError):
        logger.error("Transactional mail delivery failed for %s", purpose)


def issue_link(db, user, purpose, enqueue):
    token = secrets.token_urlsafe(40)
    now = repo.current_time()
    db.execute(delete(EmailAction).where(EmailAction.expires <= now))
    db.add(EmailAction(digest=repo.digest(token), user_id=user.id, purpose=purpose, expires=now + 900))
    address = user.email
    db.commit()
    # SMTP latency and failures must not disclose which addresses have accounts.
    enqueue(send_link, address, purpose, token)


def register(db, data, ip, enqueue):
    check_delivery()
    email = str(data.email).lower()
    throttle(db, "register-ip", ip, 15)
    throttle(db, "register", email, 4)
    hashed = hash_password(data.password)
    user = User(email=email, name=data.name, password_hash=hashed)
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return NOTICE
    issue_link(db, user, "verify", enqueue)
    return NOTICE


def request_link(db, email, purpose, ip, enqueue):
    check_delivery()
    throttle(db, "mail-ip", ip, 30)
    throttle(db, purpose, email, 4)
    user = repo.locked_user(db, email=email)
    if user and ((purpose == "reactivate") == bool(user.deactivated_at)):
        if purpose != "verify" or not user.verified_at:
            issue_link(db, user, purpose, enqueue)
    return NOTICE


def complete_link(db, token, purpose, password, ip):
    throttle(db, "consume-ip", ip, 30)
    key = repo.digest(token)
    action = db.get(EmailAction, key)
    invalid = AuthError(400, "This link is invalid or expired. Request another link.")
    if not action or action.purpose != purpose:
        raise invalid
    user = repo.locked_user(db, uid=action.user_id)
    action = db.get(EmailAction, key, with_for_update=True, populate_existing=True)
    if (not user or not action or action.expires <= repo.current_time()
            or bool(user.deactivated_at) != (purpose == "reactivate")):
        raise invalid
    if purpose in {"reset", "reactivate"}:
        user.password_hash = hash_password(password)
    elif not verify_password(password, user.password_hash):
        raise AuthError(400, "Check the password you used for this account.")
    user.verified_at = repo.current_time()
    user.deactivated_at = None
    repo.clear_links(db, user.id)
    repo.revoke(db, user.id)
    repo.clear_failures(db, user.email)
    uid = user.id
    db.commit()
    github_oauth.disconnect_all(uid)
    return {"message": "Your account is ready. Sign in to continue."}


def credentials(db, user, session):
    raw = secrets.token_urlsafe(48)
    db.add(RefreshToken(digest=repo.digest(raw), session_id=session.id, spent=False))
    result = dict(access_token=create_access_token(user, session.id), token_type="bearer",
                  session_id=session.id, user=UserResponse.model_validate(user))
    remaining = session.expires - repo.current_time()
    db.commit()
    return result, raw, remaining


def login(db, data, ip, device, old_cookie):
    email = data.email.strip().lower()
    throttle(db, "login-ip", ip, 50)
    throttle(db, "login", email, 6)
    user = repo.locked_user(db, email=email)
    valid = verify_password(data.password, user.password_hash if user and user.password_hash else DUMMY)
    if not user or not valid:
        raise AuthError(401, "Invalid email or password.")
    if user.deactivated_at:
        raise AuthError(403, "Your account is inactive. Request a reactivation link.")
    if not user.verified_at:
        raise AuthError(403, "Verify your email before signing in. You can request a new link.")
    now = repo.current_time()
    repo.clear_failures(db, email)
    if old_cookie:
        old = db.get(RefreshToken, repo.digest(old_cookie))
        if old:
            repo.revoke(db, user.id, old.session_id)
    db.execute(delete(LoginSession).where(LoginSession.user_id == user.id, LoginSession.expires <= now))
    session = LoginSession(id=secrets.token_urlsafe(32), user_id=user.id, device=device[:220],
                           created=now, last_used=now, expires=now + 30 * 86400)
    db.add(session)
    db.flush()
    return credentials(db, user, session)


def rotate(db, cookie):
    invalid = AuthError(401, "Session expired. Sign in again.")
    if not cookie or len(cookie) > 128:
        raise invalid
    user, session, token = repo.rotation_pair(db, repo.digest(cookie))
    now = repo.current_time()
    if (not user or user.deactivated_at or not user.verified_at or not token or not repo.active(session, now)):
        raise invalid
    if token.spent:
        session.revoked = now
        db.commit()
        raise invalid
    token.spent = True
    session.last_used = now
    return credentials(db, user, session)


def logout_all(db, uid):
    repo.locked_user(db, uid=uid)
    repo.revoke(db, uid)
    db.commit()
    github_oauth.disconnect_all(uid)


def manage(db, uid, sid, action, current, new=None):
    throttle(db, "sensitive", str(uid), 8)
    user = repo.locked_user(db, uid=uid)
    if not user or not repo.active(db.get(LoginSession, sid, populate_existing=True), repo.current_time()):
        raise AuthError(401, "Session expired.")
    if not verify_password(current, user.password_hash):
        raise AuthError(400, "Current password is incorrect.")
    files = []
    if action == "delete":
        files = repo.remove_account(db, uid)
    else:
        if action == "change":
            if new == current:
                raise AuthError(400, "Choose a different password.")
            user.password_hash = hash_password(new)
        elif action == "deactivate":
            user.deactivated_at = repo.current_time()
        repo.clear_links(db, uid)
        repo.revoke(db, uid)
    db.commit()
    github_oauth.disconnect_all(uid)
    for filename in files:
        try:
            if filename and Path(filename).name == filename:
                (resume_service.STORAGE_DIRECTORY / filename).unlink(missing_ok=True)
        except OSError:
            logger.error("Resume cleanup failed after account deletion.")
            raise AuthError(500, "Account deleted. Contact support for file cleanup.") from None
