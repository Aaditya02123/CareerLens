"""Real PostgreSQL contract check in a transaction-local, disposable schema."""
import io
import os
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from docx import Document
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.main import app
from app.services import resume_service


@pytest.mark.integration
def test_postgres_upgrade_and_isolation(monkeypatch, tmp_path):
    url = os.getenv("TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set TEST_POSTGRES_URL to a disposable PostgreSQL database.")
    engine = create_engine(url)
    assert engine.dialect.name == "postgresql"
    monkeypatch.setattr(resume_service, "STORAGE_DIRECTORY", tmp_path)
    mailbox = []
    monkeypatch.setattr("app.services.email_service.send_action", lambda *args: mailbox.append(args))
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            schema = "test_" + uuid4().hex
            conn.exec_driver_sql("CREATE SCHEMA " + schema)
            conn.exec_driver_sql("SET LOCAL search_path TO " + schema)
            assert conn.scalar(text("SELECT current_schema()")) == schema
            config = Config()
            config.set_main_option("script_location", "alembic")
            config.attributes["connection"] = conn
            command.upgrade(config, "0007_job_phases")
            # Early revisions use current metadata. Reproduce the old constraint explicitly.
            conn.exec_driver_sql("ALTER TABLE interview_blueprints ALTER COLUMN job_id SET NOT NULL")
            # Exercise an upgrade from a database created before the task model existed.
            command.upgrade(config, "0010_private_documents")
            conn.exec_driver_sql("DROP TABLE background_tasks")
            conn.exec_driver_sql("DROP TABLE usage_events, usage_entitlements")
            conn.exec_driver_sql("ALTER TABLE resumes DROP COLUMN size_bytes")
            command.upgrade(config, "0012_usage")
            # Simulate an actual pre-tenant schema even if the initial migration used live metadata.
            conn.exec_driver_sql("DROP TABLE IF EXISTS coding_work, coding_versions, org_campaign_progress, org_campaign_targets, org_campaigns, org_mentoring, org_reviews, org_audit, org_invitations, org_drives, "
                                 "org_memberships, org_cohorts, org_departments, organizations")
            command.upgrade(config, "0015_company_drives")
            conn.exec_driver_sql("ALTER TABLE resume_analysis DROP COLUMN IF EXISTS review, DROP COLUMN IF EXISTS preferred")
            command.upgrade(config, "head")
            assert inspect(conn).has_table("coding_work")
            assert inspect(conn).has_table("org_mentoring")
            assert inspect(conn).has_table("usage_events")
            assert "size_bytes" in {c["name"] for c in inspect(conn).get_columns("resumes")}
            assert inspect(conn).has_table("background_tasks")
            fields = inspect(conn).get_columns("interview_blueprints")
            assert next(c for c in fields if c["name"] == "job_id")["nullable"]

            def isolated_session():
                with Session(conn, join_transaction_mode="create_savepoint") as session:
                    yield session

            monkeypatch.setitem(app.dependency_overrides, get_db, isolated_session)
            with TestClient(app) as client:
                assert client.get("/me/ai-status").status_code == 401
                for first in (True, False):
                    account = dict(name="Owner" if first else "Other",
                                   email=uuid4().hex + "@example.org", password=uuid4().hex)
                    assert client.post("/auth/register", json=account).status_code == 202
                    assert client.post("/auth/verify-email", json={
                        "token": mailbox[-1][2], "password": account["password"]}).status_code == 200
                    response = client.post("/auth/login", json=account)
                    assert response.status_code == 200
                    client.headers["Authorization"] = "Bearer " + response.json()["access_token"]
                    status = client.get("/me/ai-status")
                    assert status.status_code == 200
                    assert "evaluation" in status.json()
                    assert all(set(provider) == {"provider", "status", "last_success", "last_failure",
                                                 "latency_ms", "retry_after"}
                               for task in status.json().values() for provider in task["providers"])
                    if first:
                        owner_session = response.json()["session_id"]
                        uid = response.json()["user"]["id"]
                        owner_password, owner_token = account["password"], response.json()["access_token"]
                        monkeypatch.setenv("JOB_PUBLISHER_USER_IDS", str(uid))
                        doc = Document()
                        doc.add_paragraph("Technical Skills\nPython, SQL")
                        data = io.BytesIO()
                        doc.save(data)
                        file = ("resume.docx", data.getvalue(), resume_service.ALLOWED_CONTENT_TYPES[".docx"])
                        upload = client.post("/resume", files={"file": file})
                        assert upload.status_code == 200
                        filename = upload.json()["stored_filename"]
                        rid = upload.json()["id"]
                        assert client.get("/me/privacy").json()["audio"] is False
                        choices = dict(audio=True, repository_ai=False, external_ai=False, retention_days=30)
                        assert client.put("/me/privacy", json=choices).json()["audio"] is True
                        assert client.put("/me/privacy", json={**choices, "retention_days": 1}).status_code == 422
                        document = f"/me/documents/{rid}"
                        original = client.get(document)
                        assert original.content == data.getvalue() and "attachment" in original.headers["content-disposition"]
                        second = client.post(document + "/versions", files={"file": file})
                        assert second.status_code == 201, second.text
                        assert client.post(document + "/versions", files={"file": file}).status_code == 409
                        versions = client.get("/me/documents").json()
                        assert [(v["version"], v["current"]) for v in versions] == [(2, True), (1, False)]
                        assert len(client.get(f"/users/{uid}/resumes").json()) == 1
                        assert [r["version"] for r in client.get(f"/users/{uid}/resumes?versions=true").json()] == [2,1]
                        assert client.delete("/me/documents/" + str(second.json()["id"])).status_code == 204
                        assert client.get("/me/documents").json()[0]["current"]
                        assert len(list(tmp_path.iterdir())) == 1
                        # Exercise retention on another document without affecting the first one.
                        stale = client.post("/resume", files={"file": file}).json()
                        conn.execute(text("UPDATE resumes SET created_at = now() - interval '31 days' WHERE id = :id"),
                                     {"id": stale["id"]})
                        from app.services.personal_service import maintain
                        with Session(conn, join_transaction_mode="create_savepoint") as worker:
                            maintain(worker)
                        assert client.get("/me/documents/" + str(stale["id"])).status_code == 404
                        assert client.get(document).content == data.getvalue()
                        assert not (tmp_path / stale["stored_filename"]).exists()
                        # Verify an existing local file switches provider only after a byte-for-byte read.
                        from app.services import document_storage as storage
                        from app.services.personal_service import migrate
                        blobs = {}

                        class TestBucket:
                            def put(self, key, source):
                                blobs[key] = source.read_bytes()

                            def read(self, key):
                                return blobs[key]

                            def remove(self, key):
                                blobs.pop(key, None)

                        monkeypatch.setitem(storage.PROVIDERS, "cloudinary", TestBucket())
                        with Session(conn, join_transaction_mode="create_savepoint") as worker:
                            migrate(worker, rid)
                            maintain(worker)
                        filename = client.get(f"/users/{uid}/resumes").json()[0]["stored_filename"]
                        assert client.get(document).content == data.getvalue()
                        assert filename in blobs and not list(tmp_path.iterdir())
                    else:
                        assert client.get(document).status_code == 403
                        assert client.delete(document).status_code == 403
                        assert client.get("/me/documents").json() == []
                        assert client.get("/me/privacy").json()["audio"] is False
                        assert client.delete("/auth/sessions/" + owner_session).status_code == 404
                        devices = client.get("/auth/sessions").json()
                        assert [s["id"] for s in devices] == [response.json()["session_id"]]
                    path = f"/resume/{filename}/analysis"
                    assert client.get(path).status_code == (200 if first else 403)
                    assert ("Python" in client.get("/profile").json()["skills"]) == first
                    if first:
                        assert client.get(path).status_code == 200
                        assert conn.scalar(text("SELECT count(*) FROM resume_analysis")) == 1
                    review = dict(resume_id=rid, skills=["SQL"], notes={"SQL":"Built reports"}, revision=0)
                    updated = client.patch("/profile/evidence", json=review)
                    assert updated.status_code == (200 if first else 404), updated.text
                    if first:
                        assert client.patch("/profile/evidence", json=review).status_code == 409
                        assert client.get(path).status_code == 200
                        assert client.get("/profile").json()["skills"] == ["SQL"]
                        assert client.get("/profile/evidence").json()["notes"] == review["notes"]
                    else:
                        assert client.get("/profile/evidence").json()["resume_id"] is None
                    export = client.get("/me/export")
                    assert export.status_code == 200, export.text
                    assert bool(export.json()["resume_analysis"]) == first
                    assert "password_hash" not in export.text and "refresh_tokens" not in export.text
                    job = {"title": "Developer", "source": "manual", "description": "Python"}
                    job["required_skills"] = ["Python", "SQL"]
                    published = client.post("/jobs", json=job)
                    assert published.status_code == (201 if first else 403)
                    if first:
                        jid = published.json()["id"]
                        updated = client.patch("/profile/evidence", json={"resume_id":rid, "target":jid})
                        assert updated.json()["gaps"] == ["Python"]
                        plan = client.get(f"/roadmaps/resumes/{rid}/jobs/{jid}")
                        assert plan.status_code == 200, plan.text
                        step = plan.json()["roadmap"][0]
                        assert step["skill"] == "Python"
                        assert client.patch(f"/roadmaps/items/{step['id']}/progress",
                            json={"progress_status":"completed"}).status_code == 200
                        profile = client.get("/profile/evidence").json()
                        assert "Python" in profile["completed"] and "Python" in profile["gaps"]
                        assert any("project" in s for s in profile["recommendations"])
                        edited = client.patch("/profile/evidence",json=dict(resume_id=rid, skills=["Python"],revision=1))
                        assert edited.json()["gaps"] == ["SQL"]
                        steps = client.get(f"/roadmaps/resumes/{rid}/jobs/{jid}").json()["roadmap"]
                        assert {s["skill"] for s in steps} == {"SQL","Python"}
                        conn.execute(text("UPDATE jobs SET search_query_tag='feed', posted_at=now()-interval '15 days' WHERE id=:jid"), {"jid":jid})
                        assert jid not in [j["id"] for j in client.get("/jobs").json()]
                        assert client.get(f"/jobs/{jid}").status_code == 200
                        record=client.post("/applications",json=dict(user_id=uid, job_id=jid, status="saved"))
                        aid=record.json()["id"]
                        assert client.patch(f"/applications/{aid}/status",json={"status":"applied"}).status_code == 200
                        assert client.patch(f"/applications/{aid}/status",json={"status":"withdrawn"}).status_code == 200
                        assert client.patch(f"/applications/{aid}/status",json={"status":"offer"}).status_code == 400
                    else:
                        assert client.delete(f"/applications/{aid}").status_code == 403
                    for resource in ["applications", "learning-preferences", "resumes"]:
                        result = client.get(f"/users/{uid}/{resource}")
                        assert result.status_code == (200 if first else 403)
                other_token = response.json()["access_token"]
                client.headers["Authorization"] = "Bearer " + owner_token
                assert client.delete(f"/applications/{aid}").status_code == 200
                assert client.request("DELETE", "/auth/account", json={"current_password": owner_password}).status_code == 204
                assert client.get("/auth/me").status_code == 401
                assert not (tmp_path / filename).exists() and not blobs
                assert conn.scalar(text("SELECT count(*) FROM resume_analysis")) == 0
                assert conn.scalar(text("SELECT count(*) FROM jobs")) == 1
                client.headers["Authorization"] = "Bearer " + other_token
                assert client.get("/auth/me").status_code == 200
            assert tx.is_active
        finally:
            tx.rollback()
    engine.dispose()


@pytest.mark.integration
def test_concurrent_refresh_replay_invalidates_winner():
    """Use two actual database connections so SELECT FOR UPDATE is exercised."""
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from sqlalchemy.schema import CreateSchema, DropSchema
    from app.models.auth import LoginSession, RefreshToken
    from app.models.user import User
    from app.repositories import auth_repository as repo
    from app.services.auth_service import AuthError, rotate

    url = os.getenv("TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set TEST_POSTGRES_URL to a disposable PostgreSQL database.")
    schema = "test_rotation_" + uuid4().hex
    engine = create_engine(url, execution_options={"schema_translate_map": {None: schema}})
    assert engine.dialect.name == "postgresql"
    now = repo.current_time()
    cookie = uuid4().hex
    gate = Barrier(2, timeout=10)
    with engine.begin() as conn:
        conn.execute(CreateSchema(schema))
        for model in (User, LoginSession, RefreshToken):
            model.__table__.create(conn)
    try:
        with Session(engine) as db:
            db.add(User(id=1, name="Test", email="test@example.org", verified_at=now))
            db.flush()
            db.add(LoginSession(id="one", user_id=1, device="Test", created=now,
                                last_used=now, expires=now + 300))
            db.flush()
            db.add(RefreshToken(digest=repo.digest(cookie), session_id="one", spent=False))
            db.commit()

        def attempt():
            with Session(engine) as db:
                db.execute(text("SET LOCAL lock_timeout = '5s'"))
                gate.wait()
                try:
                    rotate(db, cookie)
                    return 200
                except AuthError as exc:
                    return exc.status

        with ThreadPoolExecutor(max_workers=2) as pool:
            attempts = [pool.submit(attempt) for _ in range(2)]
            assert sorted(t.result() for t in attempts) == [200, 401]
        with Session(engine) as db:
            assert db.get(LoginSession, "one").revoked is not None
    finally:
        with engine.begin() as conn:
            conn.execute(DropSchema(schema, cascade=True))
        engine.dispose()
