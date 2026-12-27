from collections.abc import Generator
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError

from app.api import interview_execution as api_module
from app.core.database import get_db
from fastapi import FastAPI
from app.models.interview_execution import (
    InterviewExecutionSessionResponse,
    InterviewExecutionStatus,
)
from app.services.interview_execution_service import (
    EmptyInterviewBlueprintError,
    InterviewExecutionAnswerError,
    InterviewExecutionBlueprintNotFoundError,
    InterviewExecutionSessionNotFoundError,
    InvalidInterviewExecutionTransitionError,
)


@pytest.fixture
def client(monkeypatch) -> Generator[TestClient, None, None]:
    app = FastAPI()
    app.include_router(api_module.router)
    app.dependency_overrides[api_module.get_current_user] = lambda: object()
    monkeypatch.setattr(api_module, "require_owned_blueprint", lambda *args: None)
    monkeypatch.setattr(api_module, "require_owned_execution_session", lambda *args: object())
    app.dependency_overrides[get_db] = lambda: object()
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def _response():
    return InterviewExecutionSessionResponse(
        id=1,
        blueprint_id=4,
        status=InterviewExecutionStatus.CREATED,
        created_at=datetime.now(timezone.utc),
        started_at=None,
        completed_at=None,
        total_questions=1,
        answered_questions=0,
        remaining_questions=1,
        completion_percentage=0.0,
        current_question_position=1,
        next_question=None,
        answers=[],
    )


def test_create_session_returns_201(client, monkeypatch):
    class FakeService:
        def __init__(self, db):
            pass

        def create_session(self, blueprint_id):
            return _response()

    monkeypatch.setattr(api_module, "InterviewExecutionService", FakeService)
    response = client.post("/interview-preparation/blueprints/4/sessions")
    assert response.status_code == 201
    assert response.json()["status"] == "created"


@pytest.mark.parametrize(
    ("exception", "expected_status"),
    [
        (InterviewExecutionBlueprintNotFoundError("missing"), 404),
        (EmptyInterviewBlueprintError("empty"), 422),
        (SQLAlchemyError("internal"), 500),
    ],
)
def test_create_session_error_mapping(
    client,
    monkeypatch,
    exception,
    expected_status,
):
    class FakeService:
        def __init__(self, db):
            pass

        def create_session(self, blueprint_id):
            raise exception

    monkeypatch.setattr(api_module, "InterviewExecutionService", FakeService)
    response = client.post("/interview-preparation/blueprints/4/sessions")
    assert response.status_code == expected_status
    if expected_status == 500:
        assert "internal" not in response.text


def test_start_and_answer_error_mapping(client, monkeypatch):
    class FakeService:
        def __init__(self, db):
            pass

        def start_session(self, session_id):
            raise InvalidInterviewExecutionTransitionError("invalid")

        def submit_answer(self, session_id, answer_data):
            raise InterviewExecutionAnswerError("invalid answer")

    monkeypatch.setattr(api_module, "InterviewExecutionService", FakeService)
    assert client.post(
        "/interview-preparation/sessions/1/start"
    ).status_code == 409
    assert client.post(
        "/interview-preparation/sessions/1/answers",
        json={"answer": "text"},
    ).status_code == 422


def test_get_missing_session_maps_to_404(client, monkeypatch):
    class FakeService:
        def __init__(self, db):
            pass

        def get_session(self, session_id):
            raise InterviewExecutionSessionNotFoundError("missing")

    monkeypatch.setattr(api_module, "InterviewExecutionService", FakeService)
    assert client.get("/interview-preparation/sessions/1").status_code == 404


def test_evidence_requires_authentication(client):
    del client.app.dependency_overrides[api_module.get_current_user]
    root = "/interview-preparation/sessions/1/answers"
    assert client.post(root + "/2/run-code", json={
        "language": "python", "source_code": "pass"
    }).status_code == 401
    assert client.post(root + "/audio", data={"question_id": "2"},
                       files={"audio": ("answer", b"sample", "audio/webm")}).status_code == 401


def test_evidence_routes(client, monkeypatch):
    root = "/interview-preparation/sessions/1/answers"
    from types import SimpleNamespace
    client.app.dependency_overrides[api_module.get_current_user] = lambda: SimpleNamespace(id=3)
    monkeypatch.setattr(api_module, "permitted", lambda *args: False)
    denied = client.post(root + "/audio", data={"question_id": "2"},
                         files={"audio": ("answer", b"sample", "audio/webm")})
    assert denied.status_code == 403
    monkeypatch.setattr(api_module, "permitted", lambda *args: True)
    monkeypatch.setattr(api_module, "submit_audio", lambda *args: _response())
    response = client.post(root + "/audio", data={"question_id": "2"},
                           files={"audio": ("answer", b"sample", "audio/webm")})
    assert response.status_code == 201
    body = {"language": "python", "source_code": "pass"}
    assert client.post(root + "/2/run-code", json={**body, "passed_tests": 1}).status_code == 422

    def fake_run(db, session, answer_id, request):
        return dict(id=1, answer_id=answer_id, language=request.language, stdout="", stderr="",
                    passed_tests=1, total_tests=2, runtime_ms=10)

    monkeypatch.setattr(api_module, "run_code", fake_run)
    response = client.post(root + "/2/run-code", json=body)
    assert response.status_code == 201
    assert response.json()["answer_id"] == 2
