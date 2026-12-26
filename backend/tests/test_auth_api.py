import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import get_db
from app.main import app
from app.models.auth import EmailAction, LoginSession, AuthLimit, RefreshToken
from app.models.user import User
from app.api.auth import COOKIE
from app.repositories import auth_repository as repo

ACCOUNT = {"email": "person@example.org", "name": "Test Person", "password": "a strong password 2026"}
REFRESH = {"X-CareerLens": "refresh"}


@pytest.fixture
def account(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    for model in (User, LoginSession, AuthLimit, RefreshToken, EmailAction):
        model.__table__.create(engine)
    factory = sessionmaker(bind=engine, autoflush=False)
    mailbox = []

    def session():
        with factory() as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, get_db, session)
    monkeypatch.setattr("app.services.email_service.send_action", lambda *args: mailbox.append(args))
    with TestClient(app, base_url="https://testserver") as client:
        result = client.post("/auth/register", json=ACCOUNT)
        assert result.status_code == 202 and "access_token" not in result.json()
        yield client, mailbox, factory
    engine.dispose()


def login(client, **changes):
    result = client.post("/auth/login", json={**ACCOUNT, **changes})
    assert result.status_code == 200, result.text
    return {"Authorization": "Bearer " + result.json()["access_token"]}


@pytest.fixture
def signed(account):
    client, mailbox, _ = account
    data = {"token": mailbox[-1][2], "password": ACCOUNT["password"]}
    assert client.post("/auth/verify-email", json=data).status_code == 200
    return client, login(client), mailbox


def test_verification_required_and_single_use(account):
    c, mail, factory = account
    assert c.post("/auth/login", json=ACCOUNT).status_code == 403
    assert c.post("/auth/register", json=ACCOUNT).status_code == 202
    assert c.post("/auth/register", json={**ACCOUNT, "password": "short"}).status_code == 422
    assert c.post("/auth/resend-verification", json=ACCOUNT).status_code == 202
    data = {"token": mail[-1][2], "password": ACCOUNT["password"]}
    with factory() as db:
        assert db.get(EmailAction, data["token"]) is None
    assert c.post("/auth/reset-password", json=data).status_code == 400
    assert c.post("/auth/verify-email", json=data).status_code == 200
    assert c.post("/auth/verify-email", json=data).status_code == 400
    assert c.get("/auth/me", headers=login(c)).json()["name"] == ACCOUNT["name"]


def test_rotation_reuse_revokes_access_and_successor(signed):
    c, headers, _ = signed
    first = c.cookies[COOKIE]
    assert c.post("/auth/refresh").status_code == 403
    assert c.post("/auth/refresh", headers={**REFRESH, "Origin": "https://example.org"}).status_code == 403
    result = c.post("/auth/refresh", headers=REFRESH)
    assert result.status_code == 200
    assert "HttpOnly" in result.headers["set-cookie"] and "samesite=strict" in result.headers["set-cookie"].lower()
    assert first != c.cookies[COOKIE]
    with TestClient(app) as replay:
        replay.cookies.set(COOKIE, first)
        assert replay.post("/auth/refresh", headers=REFRESH).status_code == 401
    assert c.get("/auth/me", headers=headers).status_code == 401
    assert c.post("/auth/refresh", headers=REFRESH).status_code == 401


def test_session_isolation_logout_and_all_devices(signed):
    c, headers, _ = signed
    with TestClient(app) as second:
        other = login(second)
        sessions = c.get("/auth/sessions", headers=headers).json()
        assert len(sessions) == 2
        sid = next(s["id"] for s in sessions if not s["current"])
        assert c.delete("/auth/sessions/" + sid, headers=headers).status_code == 204
        assert second.get("/auth/me", headers=other).status_code == 401
        assert c.get("/auth/me", headers=headers).status_code == 200
        other = login(second)
        assert c.post("/auth/logout-all", headers=headers).status_code == 204
        assert second.get("/auth/me", headers=other).status_code == 401
        assert c.get("/auth/me", headers=headers).status_code == 401
    headers = login(c)
    assert c.post("/auth/logout", headers=headers).status_code == 204
    assert COOKIE not in c.cookies
    assert c.get("/auth/me", headers=headers).status_code == 401


def test_recovery_and_change_password(signed):
    c, headers, mail = signed
    missing = c.post("/auth/forgot-password", json={"email": "other@example.org"})
    assert missing.json() == c.post("/auth/forgot-password", json=ACCOUNT).json()
    link = {"token": mail[-1][2], "password": "recovered passphrase"}
    assert c.post("/auth/reset-password", json=link).status_code == 200
    assert c.post("/auth/reset-password", json=link).status_code == 400
    assert c.get("/auth/me", headers=headers).status_code == 401
    assert c.post("/auth/login", json=ACCOUNT).status_code == 401
    headers = login(c, password=link["password"])
    change = {"current_password": "wrong", "new_password": "a second passphrase"}
    assert c.post("/auth/change-password", json=change, headers=headers).status_code == 400
    change["current_password"] = link["password"]
    assert c.post("/auth/change-password", json=change, headers=headers).status_code == 204
    assert c.get("/auth/me", headers=headers).status_code == 401
    login(c, password=change["new_password"])


def test_expired_link_and_session(monkeypatch, signed):
    c, headers, mail = signed
    c.post("/auth/forgot-password", json=ACCOUNT)
    later = repo.current_time() + 8 * 86400
    monkeypatch.setattr(repo, "current_time", lambda: later)
    monkeypatch.setattr("app.core.security.current_time", lambda: later)
    assert c.post("/auth/reset-password", json={"token": mail[-1][2], **ACCOUNT}).status_code == 400
    assert c.get("/auth/me", headers=headers).status_code == 401
    assert c.post("/auth/refresh", headers=REFRESH).status_code == 401


def test_deactivation_and_reactivation(signed):
    c, headers, mail = signed
    confirm = {"current_password": ACCOUNT["password"]}
    assert c.post("/auth/deactivate", headers=headers, json=confirm).status_code == 204
    assert c.post("/auth/login", json=ACCOUNT).status_code == 403
    assert c.post("/auth/request-reactivation", json=ACCOUNT).status_code == 202
    assert c.post("/auth/reactivate", json={**ACCOUNT, "token": mail[-1][2]}).status_code == 200
    assert c.get("/auth/me", headers=headers).status_code == 401
    login(c)


def test_login_limits_unknown_and_invalid(account):
    c, _, _ = account
    for email in ("absent@example.org", ACCOUNT["email"]):
        data = {"email": email, "password": "wrong password"}
        for _ in range(6):
            response = c.post("/auth/login", json=data)
            assert response.status_code == 401
        blocked = c.post("/auth/login", json=data)
        assert blocked.status_code == 429 and int(blocked.headers["retry-after"]) > 0


def test_local_verification_mail(monkeypatch, tmp_path):
    from email import policy
    from email.parser import BytesParser
    from app.services import email_service
    monkeypatch.setenv("CAREERLENS_ENV", "development")
    monkeypatch.setenv("FRONTEND_URL", "http://localhost:5173")
    monkeypatch.delenv("SMTP_HOST", raising=False)
    monkeypatch.setattr(email_service, "DEV_MAILBOX", tmp_path)
    email_service.send_action(ACCOUNT["email"], "verify", "a" * 54)
    file, = tmp_path.glob("*.eml")
    msg = BytesParser(policy=policy.default).parsebytes(file.read_bytes())
    assert msg["To"] == ACCOUNT["email"]
    assert "http://localhost:5173/account#action=verify&token=" + "a" * 54 in msg.get_content()
    monkeypatch.setenv("CAREERLENS_ENV", "production")
    with pytest.raises(email_service.DeliveryError):
        email_service.send_action(ACCOUNT["email"], "reset", "private")


def test_mail_failure_does_not_disclose_accounts_or_secrets(monkeypatch, account, caplog):
    from app.services import email_service
    def fail(*args):
        raise email_service.DeliveryError("private")
    monkeypatch.setattr(email_service, "send_action", fail)
    c, _, _ = account
    known = c.post("/auth/forgot-password", json=ACCOUNT)
    absent = c.post("/auth/forgot-password", json={"email": "absent@example.org"})
    assert known.status_code == absent.status_code == 202
    assert known.json() == absent.json()
    assert "private" not in caplog.text + known.text


def test_absolute_expiration_and_wrong_delete_password(signed):
    c, headers, _ = signed
    result = c.request("DELETE", "/auth/account", headers=headers, json={"current_password": "incorrect"})
    assert result.status_code == 400
    assert c.get("/auth/me", headers=headers).status_code == 200
    now = repo.current_time()
    assert not repo.active(LoginSession(expires=now, last_used=now - 1), now)


def test_logout_all_forgets_only_current_accounts_github_handles(signed, monkeypatch):
    from app.services import github_oauth
    c, headers, _ = signed
    uid = c.get("/auth/me", headers=headers).json()["id"]
    for attr in ("_pending", "_grants"):
        monkeypatch.setattr(github_oauth, attr, {"ours": (uid,), "other": (uid + 1,)})
    assert c.post("/auth/logout-all", headers=headers).status_code == 204
    assert list(github_oauth._pending) == list(github_oauth._grants) == ["other"]


def test_expired_access_jwt_rejected_while_cookie_can_rotate(signed, monkeypatch):
    from app.core import security
    c, _, _ = signed
    monkeypatch.setattr(security, "_token_minutes", -1)
    expired = login(c)
    assert c.get("/auth/me", headers=expired).status_code == 401
    monkeypatch.setattr(security, "_token_minutes", 10)
    replacement = c.post("/auth/refresh", headers=REFRESH)
    assert replacement.status_code == 200
    headers = {"Authorization": "Bearer " + replacement.json()["access_token"]}
    assert c.get("/auth/me", headers=headers).status_code == 200
