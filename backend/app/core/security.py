from __future__ import annotations

import os
import secrets
from datetime import UTC, datetime, timedelta

import jwt
from fastapi import Depends, HTTPException, Request, status
from app.models.auth import LoginSession
from app.repositories.auth_repository import active, current_time
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt.exceptions import InvalidTokenError
from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.interview_blueprint import InterviewBlueprint
from app.models.interview_execution import InterviewExecutionSession
from app.models.interview_session import InterviewSession
from app.models.learning_roadmap_db import LearningRoadmap, LearningRoadmapItem
from app.models.resume import Resume
from app.models.user import User

_bearer_scheme = HTTPBearer(auto_error=False)
_password_hash = PasswordHash.recommended()
_development_secret = secrets.token_urlsafe(48)
_algorithm = os.getenv("JWT_ALGORITHM", "HS256")
if _algorithm not in {"HS256", "HS384", "HS512"}:
    raise RuntimeError("Unsupported JWT signing algorithm.")
_token_minutes = min(15, max(1, int(os.getenv("JWT_ACCESS_TOKEN_EXPIRE_MINUTES", "10"))))


def _jwt_secret() -> str:
    secret = os.getenv("JWT_SECRET")
    environment = os.getenv("CAREERLENS_ENV", "development")
    if secret and len(secret.strip()) >= 32 and secret != "replace-with-a-random-32-byte-secret":
        return secret
    if environment == "development":
        return _development_secret
    raise RuntimeError("Configure a strong JWT_SECRET of at least 32 characters.")


# Validate before accepting registration writes or processing credentials.
_jwt_secret()


def hash_password(password: str) -> str:
    if len(password) < 12:
        raise ValueError("Password must contain at least 12 characters.")
    return _password_hash.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    return bool(password_hash) and _password_hash.verify(password, password_hash)


def create_access_token(user: User, session_id: str) -> str:
    expires_at = datetime.now(UTC) + timedelta(minutes=_token_minutes)
    return jwt.encode(
        {"sub": str(user.id), "sid": session_id, "exp": expires_at, "type": "access"},
        _jwt_secret(),
        algorithm=_algorithm,
    )


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None:
        raise HTTPException(status_code=401, detail="Authentication is required.")
    try:
        payload = jwt.decode(
            credentials.credentials,
            _jwt_secret(),
            algorithms=[_algorithm],
            options={"require": ["sub", "exp", "sid", "type"]},
        )
        sid = payload["sid"]
        if not isinstance(sid, str) or not sid or payload["type"] != "access":
            raise ValueError
        user_id = int(payload["sub"])
        if not 1 <= user_id <= 2_147_483_647:
            raise ValueError
    except (InvalidTokenError, KeyError, TypeError, ValueError, OverflowError) as error:
        raise HTTPException(status_code=401, detail="Invalid authentication token.") from error

    user = db.get(User, user_id)
    session = db.get(LoginSession, sid)
    if (user is None or not user.verified_at or user.deactivated_at is not None
            or not active(session, current_time()) or session.user_id != user.id):
        raise HTTPException(401, "Session expired or revoked. Sign in again.")
    request.state.session_id = sid
    return user


def require_current_user_id(user_id: int, current_user: User) -> None:
    if user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")


def require_owned_resume(resume_id: int, current_user: User, db: Session) -> Resume:
    resume = db.get(Resume, resume_id)
    if resume is None:
        raise HTTPException(status_code=404, detail="Resume not found.")
    if resume.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied.")
    return resume


def require_owned_resume_filename(
    stored_filename: str, current_user: User, db: Session
) -> Resume:
    resume = db.scalar(
        select(Resume).where(Resume.stored_filename == stored_filename)
    )
    if resume is None:
        raise HTTPException(status_code=404, detail="Resume not found.")
    if resume.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied.")
    return resume


def require_owned_legacy_session(
    session_id: int, current_user: User, db: Session
) -> InterviewSession:
    interview_session = db.get(InterviewSession, session_id)
    if interview_session is None:
        raise HTTPException(status_code=404, detail="Interview session not found.")
    if interview_session.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied.")
    return interview_session


def require_owned_blueprint(
    blueprint_id: int, current_user: User, db: Session
) -> InterviewBlueprint:
    blueprint = db.get(InterviewBlueprint, blueprint_id)
    if blueprint is None:
        raise HTTPException(status_code=404, detail="Interview blueprint not found.")
    require_owned_resume(blueprint.resume_id, current_user, db)
    return blueprint


def require_owned_execution_session(
    session_id: int, current_user: User, db: Session
) -> InterviewExecutionSession:
    execution_session = db.get(InterviewExecutionSession, session_id)
    if execution_session is None:
        raise HTTPException(status_code=404, detail="Interview session not found.")
    require_owned_blueprint(execution_session.blueprint_id, current_user, db)
    return execution_session


def require_owned_roadmap_item(
    item_id: int, current_user: User, db: Session
) -> LearningRoadmapItem:
    item = db.get(LearningRoadmapItem, item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Learning roadmap item not found.")
    roadmap = db.get(LearningRoadmap, item.roadmap_id)
    if roadmap is None:
        raise HTTPException(status_code=404, detail="Learning roadmap not found.")
    require_owned_resume(roadmap.resume_id, current_user, db)
    return item


def is_platform_admin(uid: int) -> bool:
    return str(uid) in {value.strip() for value in os.getenv("PLATFORM_ADMIN_IDS", "").split(",")}


def require_job_publisher(current_user: User = Depends(get_current_user)) -> User:
    allowed = {item.strip() for item in os.getenv("JOB_PUBLISHER_USER_IDS", "").split(",")}
    if str(current_user.id) not in allowed and not is_platform_admin(current_user.id):
        raise HTTPException(403, "Job publishing permission required.")
    return current_user
