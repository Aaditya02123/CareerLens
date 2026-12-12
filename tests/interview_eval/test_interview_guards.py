"""Regression checks for time, access, generation limits and answer binding."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core import interview_limits
from app.core.database import get_db
from app.core.security import get_current_user
from app.main import app
from app.models.interview_execution import (
    InterviewExecutionSession, InterviewExecutionStatus, InterviewSessionAnswerCreate,
)
from app.services.interview_execution_service import (
    InterviewExecutionAnswerError, InterviewExecutionService,
)
from app.services.llm import ollama_generator
from interview_client import OwnedResources


def test_session_deadline_survives_reload_and_blocks_an_answer(monkeypatch):
    record = InterviewExecutionSession(
        status=InterviewExecutionStatus.IN_PROGRESS,
        started_at=datetime.now(timezone.utc) - timedelta(minutes=16),
    )
    from app.models.interview_blueprint import InterviewBlueprint

    record.blueprint = InterviewBlueprint(duration_minutes=15)
    assert record.expires_at == record.started_at + timedelta(minutes=15)
    assert record.expired
    service = InterviewExecutionService(object())
    monkeypatch.setattr(service.repository, "get_by_id_for_update", lambda _: record)
    with pytest.raises(InterviewExecutionAnswerError, match="Time is up"):
        service.submit_answer(1, InterviewSessionAnswerCreate(answer="Late answer"))


def test_answer_size_limit():
    with pytest.raises(ValidationError):
        InterviewSessionAnswerCreate(answer="x" * 12001)


def test_generation_limit_is_per_user_and_recovers(monkeypatch):
    monkeypatch.setattr(interview_limits, "_requests", {})
    monkeypatch.setattr(interview_limits, "_LIMIT", 1)
    monkeypatch.setattr(interview_limits, "monotonic", lambda: 0)
    owner = SimpleNamespace(id=1)
    interview_limits.limit_interview_generation(owner)
    interview_limits.limit_interview_generation(SimpleNamespace(id=2))
    with pytest.raises(HTTPException) as error:
        interview_limits.limit_interview_generation(owner)
    assert error.value.status_code == 429
    assert int(error.value.headers["Retry-After"]) > 0
    monkeypatch.setattr(interview_limits, "monotonic", lambda: 61)
    interview_limits.limit_interview_generation(owner)


def test_outage_circuit_limits_only_the_failed_endpoint(monkeypatch):
    monkeypatch.setattr(ollama_generator, "_retry_at", {})
    with pytest.raises(ConnectionError):
        with ollama_generator._generation_slot("local-a"):
            raise ConnectionError()
    with pytest.raises(ollama_generator.OllamaProviderUnavailableError):
        with ollama_generator._generation_slot("local-a"):
            pytest.fail("An open circuit admitted another request")
    with ollama_generator._generation_slot("local-b"):
        pass


def test_route_rejects_anonymous_and_unrelated_owners(monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, get_db, OwnedResources)
    with TestClient(app) as client:
        url = "/interview-preparation/sessions/1"
        assert client.get(url).status_code == 401
        monkeypatch.setitem(app.dependency_overrides, get_current_user, lambda: SimpleNamespace(id=8))
        assert client.get(url).status_code == 403
