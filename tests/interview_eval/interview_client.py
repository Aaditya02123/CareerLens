"""Owned resources for FastAPI interview route tests."""

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.core.database import get_db
from app.core.security import get_current_user
from app.main import app
from app.models.interview_blueprint import InterviewBlueprint
from app.models.interview_execution import InterviewExecutionSession
from app.models.resume import Resume


class OwnedResources:
    def get(self, model, record_id):
        if model is Resume:
            return SimpleNamespace(id=record_id, user_id=7)
        if model is InterviewBlueprint:
            return SimpleNamespace(id=record_id, resume_id=1)
        if model is InterviewExecutionSession:
            return SimpleNamespace(id=record_id, blueprint_id=4)
        raise AssertionError(model)


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, get_db, OwnedResources)
    monkeypatch.setitem(app.dependency_overrides, get_current_user, lambda: SimpleNamespace(id=7))
    with TestClient(app) as authenticated:
        yield authenticated
