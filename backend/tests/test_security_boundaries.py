"""Exercise the mounted routes with signed tokens and isolated ownership records."""
import asyncio
import io
import re
from types import SimpleNamespace
from unittest.mock import Mock
from zipfile import ZipFile

import pytest
from docx import Document
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import create_access_token
from app.core.urls import public_link
from app.main import app
from app.models.user import User
from app.repositories.application_repository import ApplicationRepository, ConcurrentStatusChange
from app.services import github_oauth as oauth, resume_service as resumes
from app.services.github_repo_service import parse_github_repo_identifier, GitHubRepoError


def request_fixture(method, route):
    path = re.sub(r"{[^}]+}", "9", route)
    if path.endswith("/versions"):
        return path, dict(files={"file": ("resume.pdf", b"x", "application/pdf")})
    if path.endswith("/answers/audio"):
        return path, dict(data={"question_id": "1"}, files={"audio": ("x.webm", b"x", "audio/webm")})
    payload = {
        "learning-preferences": {"weekly_hours": 3},
        "progress": {"progress_status": "completed"},
        "status": {"status": "completed" if "interview" in path else "applied"},
        "applications": {"user_id": 9, "job_id": 1, "status": "saved"},
        "interview-sessions": {"user_id": 3, "resume_id": 9, "job_id": 1},
        "answers": {"answer": "Example", "question_id": 1},
        "run-code": {"language": "python", "source_code": "print(1)"},
        "adaptive-decision": {"parent_question_id": 1},
        "proctoring-events": {"event_type": "tab_switch"},
    }.get(path.split("/")[-1], {})
    return path, {"json": payload} if method in ("post", "patch", "put") else {}


def operations():
    return [(method, path) for path, methods in app.openapi()["paths"].items()
            for method in methods if path not in {"/health", "/ready", "/auth/register", "/auth/login", "/auth/refresh",
            "/auth/forgot-password", "/auth/reset-password", "/auth/verify-email", "/auth/resend-verification",
            "/auth/reactivate", "/auth/request-reactivation"}]


@pytest.mark.parametrize("method,route", operations())
def test_auth_required(method, route):
    path, kwargs = request_fixture(method, route)
    with TestClient(app) as client:
        assert client.request(method, path, **kwargs).status_code == 401


@pytest.mark.parametrize("method,route", [
    (method, path) for method, path in operations()
    if re.search(r"{(resume_id|stored_filename|session_id|item_id|user_id|blueprint_id|application_id)}", path)
    or path in ("/applications", "/interview-sessions")
])
def test_foreign_resources_are_forbidden(monkeypatch, method, route):
    user = User(id=3, verified_at=1)
    other = SimpleNamespace(id=9, user_id=9, resume_id=9, roadmap_id=9, blueprint_id=9)
    db = Mock()
    login = SimpleNamespace(user_id=3, expires=2_100_000_000, last_used=2_000_000_000, revoked=None)
    db.get.side_effect = lambda model, key: user if model is User else (
        login if model.__tablename__ == "login_sessions" else other)
    db.scalar.return_value = other
    monkeypatch.setitem(app.dependency_overrides, get_db, lambda: db)
    path, kwargs = request_fixture(method, route)
    with TestClient(app, headers={"Authorization": "Bearer " + create_access_token(user, "signed-test-session")}) as client:
        response = client.request(method, path, **kwargs)
        assert response.status_code == 403, response.text
    db.commit.assert_not_called()
    db.delete.assert_not_called()


def test_user_and_job_creation(owned_client, monkeypatch):
    assert owned_client.post("/users", json={}).status_code in {404, 405}
    monkeypatch.delenv("JOB_PUBLISHER_USER_IDS", raising=False)
    assert owned_client.post("/jobs", json={}).status_code == 403
    monkeypatch.setenv("JOB_PUBLISHER_USER_IDS", "13, 3")
    assert owned_client.post("/jobs", json={}).status_code == 422


def test_validation_and_size_limits(owned_client):
    for email, name in [("bad", "Alice"), ("user@example.org", "  ")]:
        result = owned_client.post("/auth/register", json=dict(
            email=email, name=name, password="sensitive-secret"))
        assert result.status_code == 422
        assert "sensitive-secret" not in result.text
    result = owned_client.post("/auth/login", content=b"x" * 1_048_577)
    assert result.status_code == 413
    assert owned_client.get("/health").headers["cache-control"] == "no-store"


def test_safe_database_failure(monkeypatch):
    db = Mock()
    db.get.side_effect = SQLAlchemyError("database password marker")
    monkeypatch.setitem(app.dependency_overrides, get_db, lambda: db)
    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/auth/me", headers={"Authorization": "Bearer " + create_access_token(User(id=3), "test")})
    assert response.status_code == 500 and "marker" not in response.text


def test_real_documents_and_cleanup(tmp_path, monkeypatch):
    monkeypatch.setattr(resumes, "STORAGE_DIRECTORY", tmp_path)
    doc = Document()
    doc.add_paragraph("Project experience")
    buffer = io.BytesIO()
    doc.save(buffer)
    pdf = PdfWriter()
    pdf.add_blank_page(300, 400)
    pdf_bytes = io.BytesIO()
    pdf.write(pdf_bytes)
    db = Mock()
    db.commit.side_effect = SQLAlchemyError("internal")
    for suffix, data in [(".docx", buffer.getvalue()), (".pdf", pdf_bytes.getvalue())]:
        file = resumes.UploadFile(io.BytesIO(data), filename="resume" + suffix,
                                  headers={"content-type": resumes.ALLOWED_CONTENT_TYPES[suffix]})
        with pytest.raises(SQLAlchemyError):
            asyncio.run(resumes.store_resume(file, 3, db))
        assert not list(tmp_path.iterdir())
    assert db.rollback.call_count == 2


@pytest.mark.parametrize("name", ["word/vbaProject.bin", "../file", "word/embeddings/file", "bad.xml"])
def test_unsafe_docx(tmp_path, name):
    path = tmp_path / "resume.docx"
    Document().save(path)
    with ZipFile(path, "a") as archive:
        archive.writestr(name, b"<!DOCTYPE doc>" if name.endswith("xml") else b"x")
    with pytest.raises(resumes.UnsupportedResumeTypeError):
        resumes._validate_document(path)


@pytest.mark.parametrize("suffix,body", [(".pdf", b"%PDF-incorrect"), (".docx", b"PK\x03\x04incorrect")])
def test_invalid_content(tmp_path, suffix, body):
    path = tmp_path / ("file" + suffix)
    path.write_bytes(body)
    with pytest.raises(resumes.UnsupportedResumeTypeError):
        resumes._validate_document(path)


@pytest.mark.parametrize("value", ["http://127.0.0.1/test", "file:///tmp", "https://name:secret@example.org/",
                                   "javascript:void(0)", "https://evil.example/github.com/user/project"])
def test_repository_references(value):
    with pytest.raises(GitHubRepoError):
        parse_github_repo_identifier(value)
    if "evil.example" not in value:
        assert not public_link(value)


@pytest.mark.parametrize("mode", ["app", "oauth"])
def test_oauth_state_and_grant(monkeypatch, owned_client, mode):
    monkeypatch.setenv("GITHUB_AUTH_MODE", mode)
    callback = "https://career.example/github-callback.html"
    for key, value in [("CLIENT_ID", "client"), ("CLIENT_SECRET", "private"), ("REDIRECT_URI", callback)]:
        monkeypatch.setenv("GITHUB_" + key, value)
    assert owned_client.get("/github/oauth/authorize-url", params={"redirect_uri": callback + "?other"}).status_code == 400
    start = owned_client.get("/github/oauth/authorize-url", params={"redirect_uri": callback}).json()
    assert ("scope=" in start["authorize_url"]) == (mode == "oauth")
    assert "code_challenge_method=S256" in start["authorize_url"]
    assert "private" not in str(start)
    with pytest.raises(oauth.OAuthError):
        oauth.exchange(9, start["state"], "code")
    http = Mock()
    http.post.return_value.json.return_value = {"access_token": "provider-token", "scope": "" if mode == "app" else "read:user"}
    http.get.return_value.json.return_value = {"login": "example"}
    fake = Mock()
    fake.return_value.__enter__ = Mock(return_value=http)
    fake.return_value.__exit__ = Mock(return_value=False)
    monkeypatch.setattr(oauth.httpx, "Client", fake)
    payload = {"state": start["state"], "code": "code"}
    result = owned_client.post("/github/oauth/callback", json=payload)
    assert result.status_code == 200 and "provider-token" not in result.text
    handle = result.json()["connection"]
    assert oauth.resolve(3, handle) == "provider-token"
    with pytest.raises(oauth.OAuthError):
        oauth.resolve(9, handle)
    assert owned_client.post("/github/oauth/callback", json=payload).status_code == 400
    oauth.disconnect(9, handle)
    assert oauth.resolve(3, handle) == "provider-token"
    assert owned_client.post("/github/oauth/disconnect", json={"connection": handle}).status_code == 204
    with pytest.raises(oauth.OAuthError):
        oauth.resolve(3, handle)
    pending = oauth.authorize(3, callback)
    monkeypatch.setattr(oauth, "monotonic", lambda: float("inf"))
    with pytest.raises(oauth.OAuthError):
        oauth.exchange(3, pending["state"], "code")
    with pytest.raises(oauth.OAuthError):
        oauth.resolve(3, handle)


def test_application_concurrent_change():
    engine = create_engine("sqlite://")
    with Session(engine) as session:
        session.execute(text("create table applications (id int, user_id int, status text, updated_at timestamp)"))
        session.execute(text("insert into applications values (1, 3, 'rejected', null)"))
        session.commit()
        stale = SimpleNamespace(id=1, user_id=3, status="saved")
        with pytest.raises(ConcurrentStatusChange):
            ApplicationRepository(session).update_status(stale, "applied")
        assert session.scalar(text("select status from applications")) == "rejected"


def test_profile_only_uses_owner_analysis(owned_client, monkeypatch):
    from app.repositories.resume_analysis_repository import ResumeAnalysisRepository
    latest = Mock(return_value=SimpleNamespace(categorized_skills={"skills": [{"name": "Rust"}]}))
    monkeypatch.setattr(ResumeAnalysisRepository, "latest_for_user", latest)
    assert owned_client.get("/profile").json() == {"name": "Test owner", "target_role": "", "skills": ["Rust"]}
    latest.assert_called_once_with(3)


def test_stale_submission_cannot_advance_another_question():
    from app.models.interview_execution import InterviewExecutionStatus, InterviewSessionAnswerCreate
    from app.services.interview_execution_service import InterviewExecutionService, InterviewExecutionAnswerError
    service = InterviewExecutionService(Mock())
    service._get_session = Mock(return_value=SimpleNamespace(status=InterviewExecutionStatus.IN_PROGRESS))
    service.repository = Mock()
    service.repository.get_next_unanswered_question.return_value = SimpleNamespace(id=6)
    with pytest.raises(InterviewExecutionAnswerError, match="changed"):
        service.submit_answer(1, InterviewSessionAnswerCreate(answer="response", session_question_id=5))
    service.repository.create_answer_and_advance.assert_not_called()


def test_practice_role_has_no_invented_requirements():
    from app.services.practice_role import practice_role
    from app.services.interview_roadmap_service import InterviewRoadmapSyncService
    job = practice_role("QA Engineer")
    assert job.title == "QA Engineer" and not job.required_skills
    db = Mock()
    db.get.side_effect = [SimpleNamespace(blueprint_id=4), SimpleNamespace(job_id=None, resume_id=2)]
    with pytest.raises(ValueError, match="Choose a job"):
        InterviewRoadmapSyncService(db).sync_gaps_to_roadmap(9)
    db.add.assert_not_called()


def test_provider_limits_and_no_redirect():
    from app.core.outbound import read_text, NoRedirect
    assert NoRedirect().redirect_request(None, None, 302, "", {}, "https://example.org") is None
    with pytest.raises(ValueError):
        read_text(io.BytesIO(b"x" * 4_000_001))


def test_untrusted_skill_stays_in_data():
    from app.services.llm.interview_llama import generate_questions
    provider = Mock()
    provider.generate_structured.return_value = '{"q":"How would you test this behavior?"}'
    text = "untrusted skill input"
    plan = [dict(question_id="q", code_context=None, expected_answer_topics=[text],
                 assessment_objective="Test behavior", category="technical")]
    generate_questions(provider, plan, SimpleNamespace(title="Engineer"),
                       SimpleNamespace(difficulty="easy", focus_competencies=[]))
    args = provider.generate_structured.call_args.kwargs
    assert text not in args["system_prompt"] and text in args["prompt"]


def test_archive_limits(tmp_path):
    path = tmp_path / "resume.docx"
    Document().save(path)
    with ZipFile(path, "a") as archive:
        for n in range(513):
            archive.writestr(str(n), "")
    with pytest.raises(resumes.UnsupportedResumeTypeError):
        resumes._validate_document(path)


def test_invalid_token_configuration(monkeypatch):
    from app.core.security import _jwt_secret
    monkeypatch.setenv("CAREERLENS_ENV", "production")
    monkeypatch.setenv("JWT_SECRET", "short")
    with pytest.raises(RuntimeError):
        _jwt_secret()


def test_scorecard_update_locks_before_reading():
    from app.repositories.interview_evaluation_repository import InterviewEvaluationRepository
    db = Mock()
    db.scalars.return_value.all.return_value = []
    InterviewEvaluationRepository(db).list_by_session_id(5, for_update=True)
    assert "FOR UPDATE" in str(db.scalar.call_args.args[0])
    assert [call[0] for call in db.method_calls][:2] == ["scalar", "scalars"]


def test_provider_credentials_are_scoped(monkeypatch):
    from app.services import github_repo_service as github
    monkeypatch.setenv("GITHUB_TOKEN", "not-for-shared-use")
    response = io.BytesIO(b"{}")
    transport = Mock(return_value=response)
    monkeypatch.setattr(github, "open_provider", transport)
    github._default_github_get("/user")
    assert "Authorization" not in transport.call_args.args[0].headers


def test_session_cleanup_on_exception(monkeypatch):
    from app.core import database
    db = Mock()
    monkeypatch.setattr(database, "SessionLocal", lambda: db)
    dependency = database.get_db()
    assert next(dependency) is db
    with pytest.raises(RuntimeError):
        dependency.throw(RuntimeError("failed transaction"))
    db.rollback.assert_called_once()
    db.close.assert_called_once()


@pytest.mark.parametrize("method,path,target", [
    ("get", "/recommendations/resumes/1", "app.api.job_recommendation.recommend_jobs_for_resume"),
    ("get", "/matching/resumes/1/jobs", "app.api.job_ranking.rank_jobs_for_resume"),
    ("post", "/interview-preparation/sessions/1/sync-roadmap",
     "app.api.interview_proctoring.InterviewRoadmapSyncService.sync_gaps_to_roadmap"),
])
def test_service_validation_does_not_echo_private_inputs(owned_client, monkeypatch, method, path, target):
    monkeypatch.setattr(target, Mock(side_effect=ValueError("provider-secret")))
    response = owned_client.request(method, path)
    assert response.status_code == 400
    assert "provider-secret" not in response.text


def test_read_only_scorecard_does_not_lock_session():
    from app.repositories.interview_evaluation_repository import InterviewEvaluationRepository
    db = Mock()
    db.scalars.return_value.all.return_value = []
    InterviewEvaluationRepository(db).list_by_session_id(4)
    db.scalar.assert_not_called()
