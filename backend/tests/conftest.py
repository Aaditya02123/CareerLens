import os
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

# Provide a safe in-memory fallback for test collection and unit tests
os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("INTERVIEW_DOCUMENTATION", "0")
os.environ.setdefault("INTERVIEW_PREPARE_EXAMPLES", "0")


@pytest.fixture
def owned_client(monkeypatch):
    """Exercise real bearer authentication and ownership checks with an isolated DB double."""
    from fastapi.testclient import TestClient
    from app.core.database import get_db
    from app.core.security import create_access_token
    from app.main import app
    from app.models.user import User

    owner = User(id=3, verified_at=1, name="Test owner", email="owner@example.test")

    def lookup(model, key):
        if model.__tablename__ == "login_sessions":
            return SimpleNamespace(user_id=3, expires=2_100_000_000, last_used=2_000_000_000, revoked=None)
        if model is User:
            return owner if key == owner.id else None
        return SimpleNamespace(id=key, user_id=owner.id, blueprint_id=1, resume_id=1, roadmap_id=1)

    db = Mock()
    db.get.side_effect = lookup
    monkeypatch.setitem(app.dependency_overrides, get_db, lambda: db)
    with TestClient(app, headers={"Authorization": f"Bearer {create_access_token(owner, 'signed-test-session')}"}) as client:
        yield client
