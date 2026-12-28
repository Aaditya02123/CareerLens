import logging
from unittest.mock import Mock

import pytest
from cryptography.fernet import Fernet
from fastapi import HTTPException
from sqlalchemy.exc import SQLAlchemyError

from app.api import health
from app.core import monitoring, runtime


def test_staging_preflight(monkeypatch):
    origin = "https://localhost:8443"
    for key, value in dict(CAREERLENS_ENV="staging", STAGING_CAPTURE="1",
                           DATABASE_URL="postgresql+psycopg://localhost/test",
                           FRONTEND_URL=origin, CORS_ALLOW_ORIGINS=origin,
                           JWT_SECRET="a"*48, TASK_QUEUE_KEY=Fernet.generate_key().decode(),
                           PISTON_URL="", MAIL_FROM="test@localhost").items():
        monkeypatch.setenv(key, value)
    runtime.validate()
    for key, value in (("DATABASE_URL", "sqlite://"), ("CORS_ALLOW_ORIGINS", "*"),
                       ("PISTON_URL", "http://runner"), ("JWT_SECRET", "short")):
        with monkeypatch.context() as patch:
            patch.setenv(key, value)
            with pytest.raises(RuntimeError):
                runtime.validate()
    monkeypatch.setenv("CAREERLENS_ENV", "production")
    monkeypatch.setenv("SMTP_HOST", "smtp.example.org")
    with pytest.raises(RuntimeError, match="loopback"):
        runtime.validate()


def test_readiness_requires_current_schema():
    db = Mock()
    db.scalar.return_value = health.HEAD
    assert health.ready(db) == {"status": "ready"}
    db.scalar.return_value = "old"
    for error in (None, SQLAlchemyError("private details")):
        db.scalar.side_effect = error
        with pytest.raises(HTTPException) as exc:
            health.ready(db)
        assert exc.value.status_code == 503 and "private" not in exc.value.detail
    db.rollback.assert_called_once()


def test_monitor_outage_and_log_privacy(monkeypatch):
    monkeypatch.setenv("REDIS_URL", "redis://localhost")
    monkeypatch.setattr(monitoring, "store", Mock(side_effect=OSError("offline")))
    monitoring.heartbeat()
    monitoring.record("http_error", status=500)
    assert monitoring.snapshot()["monitor"] == "unavailable"
    record = logging.makeLogRecord(dict(name="careerlens.events",
                                        msg='{"event":"http_error","body":"private"}'))
    line = monitoring.SafeJSON().format(record)
    assert "http_error" in line and "private" not in line


@pytest.mark.parametrize("scheme", ["http", "https"])
def test_runner_authentication(monkeypatch, scheme):
    from app.services import code_execution_service as code

    send = Mock(side_effect=TimeoutError)
    monkeypatch.setattr(code, "post_json", send)
    monkeypatch.setenv("PISTON_TOKEN", "runner-secret")
    with pytest.raises(TimeoutError):
        code.execute_cases(Mock(language="python", source_code="print(1)"),
                           [code.Case(expected="1")], scheme + "://runner")
    assert send.call_args.args[2].get("Authorization") == (
        "Bearer runner-secret" if scheme == "https" else None
    )
