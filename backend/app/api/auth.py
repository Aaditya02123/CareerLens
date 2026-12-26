import os

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.user import User, UserResponse
from app.repositories import auth_repository as repo
from app.services import auth_service as service


def trusted_origin(request: Request):
    origin = request.headers.get("origin")
    if origin and origin not in request.app.state.trusted_origins:
        raise HTTPException(403, "Untrusted request origin.")


router = APIRouter(prefix="/auth", tags=["Authentication"], dependencies=[Depends(trusted_origin)])
SECURE = os.getenv("CAREERLENS_ENV", "development") != "development"
COOKIE = "__Host-careerlens" if SECURE else "careerlens_refresh"


def set_session(response, result):
    body, value, remaining = result
    response.set_cookie(COOKIE, value, httponly=True, secure=SECURE, samesite="strict",
                        path="/", max_age=max(0, remaining))
    return body


def clear_session(response):
    response.delete_cookie(COOKIE, httponly=True, secure=SECURE, samesite="strict", path="/")


def address(request):
    return request.client.host if request.client else "unknown"


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    name: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=12, max_length=128, repr=False)

    @field_validator("email", mode="before")
    @classmethod
    def reject_display_address(cls, value):
        if not isinstance(value, str) or "<" in value or ">" in value:
            raise ValueError("Enter a single email address")
        return value.strip().lower()

    @field_validator("name", mode="before")
    @classmethod
    def clean_name(cls, value):
        if not isinstance(value, str) or not value.isprintable():
            raise ValueError("Invalid name")
        return value.strip()


class LoginRequest(BaseModel):
    email: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=128, repr=False)


class EmailRequest(BaseModel):
    email: EmailStr


class LinkRequest(BaseModel):
    token: str = Field(pattern=r"^[a-zA-Z0-9_-]{54}$", repr=False)
    password: str = Field(min_length=12, max_length=128, repr=False)


class Confirmation(BaseModel):
    current_password: str = Field(min_length=1, max_length=128, repr=False)


class PasswordChange(Confirmation):
    new_password: str = Field(min_length=12, max_length=128, repr=False)


@router.post("/register", status_code=202)
def register(payload: RegisterRequest, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    return service.register(db, payload, address(request), tasks.add_task)


@router.post("/login")
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    return set_session(response, service.login(db, payload, address(request),
                       request.headers.get("user-agent", "Unknown device"), request.cookies.get(COOKIE)))


@router.post("/refresh")
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    if request.headers.get("x-careerlens") != "refresh":
        raise HTTPException(403, "Missing refresh header.")
    return set_session(response, service.rotate(db, request.cookies.get(COOKIE)))


@router.post("/resend-verification", status_code=202)
def resend(payload: EmailRequest, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    return service.request_link(db, payload.email.lower(), "verify", address(request), tasks.add_task)


@router.post("/forgot-password", status_code=202)
def forgot(payload: EmailRequest, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    return service.request_link(db, payload.email.lower(), "reset", address(request), tasks.add_task)


@router.post("/request-reactivation", status_code=202)
def request_reactivation(payload: EmailRequest, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    return service.request_link(db, payload.email.lower(), "reactivate", address(request), tasks.add_task)


@router.post("/verify-email")
def verify(payload: LinkRequest, request: Request, db: Session = Depends(get_db)):
    return service.complete_link(db, payload.token, "verify", payload.password, address(request))


@router.post("/reset-password")
def reset(payload: LinkRequest, request: Request, db: Session = Depends(get_db)):
    return service.complete_link(db, payload.token, "reset", payload.password, address(request))


@router.post("/reactivate")
def reactivate(payload: LinkRequest, request: Request, db: Session = Depends(get_db)):
    return service.complete_link(db, payload.token, "reactivate", payload.password, address(request))


@router.get("/me", response_model=UserResponse)
def me(current_user: User = Depends(get_current_user)):
    return current_user


@router.get("/sessions")
def list_sessions(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [dict(id=s.id, device=s.device, created=s.created, last_used=s.last_used,
                 expires=min(s.expires, s.last_used + 604800), current=s.id == request.state.session_id)
            for s in repo.sessions(db, user.id) if repo.active(s, repo.current_time())]


@router.delete("/sessions/{login_id}", status_code=204)
def end_session(login_id: str, request: Request, response: Response,
                user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    if not repo.revoke(db, user.id, login_id):
        raise HTTPException(404, "Session not found.")
    db.commit()
    if login_id == request.state.session_id:
        clear_session(response)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, user: User = Depends(get_current_user),
           db: Session = Depends(get_db)) -> None:
    repo.revoke(db, user.id, request.state.session_id)
    db.commit()
    clear_session(response)


@router.post("/logout-all", status_code=204)
def logout_all(response: Response, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    service.logout_all(db, user.id)
    clear_session(response)


@router.post("/change-password", status_code=204)
def change(payload: PasswordChange, request: Request, response: Response,
           user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    service.manage(db, user.id, request.state.session_id, "change", payload.current_password, payload.new_password)
    clear_session(response)


@router.post("/deactivate", status_code=204)
def deactivate(payload: Confirmation, request: Request, response: Response,
               user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    service.manage(db, user.id, request.state.session_id, "deactivate", payload.current_password)
    clear_session(response)


@router.delete("/account", status_code=204)
def remove(payload: Confirmation, request: Request, response: Response,
           user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    service.manage(db, user.id, request.state.session_id, "delete", payload.current_password)
    clear_session(response)
