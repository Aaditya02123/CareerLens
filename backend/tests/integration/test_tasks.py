"""Exercise the worker and HTTP boundary with a disposable PostgreSQL schema."""
import os
from uuid import uuid4

import pytest
from cryptography.fernet import Fernet
from docx import Document
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app import worker
from app.core.database import Base, get_db
from app.core.security import create_access_token
from app.main import app
from app.models.auth import LoginSession
from app.models.resume import Resume
from app.models.user import User
from app.repositories import tasks
from app.services import resume_service


def test_operations_authorization(queue, monkeypatch):
    _, client, (owner, admin) = queue
    monkeypatch.setenv("USAGE_ADMIN_IDS", "2")
    monkeypatch.delenv("REDIS_URL", raising=False)
    path = "/admin/operations"
    assert client.get(path).status_code == 401
    assert client.get(path, headers=owner).status_code == 403
    response = client.get(path, headers=admin)
    assert response.status_code == 200
    assert response.json()["monitor"] == "unavailable"
    assert "queue" in response.json()


@pytest.fixture
def queue(monkeypatch, tmp_path):
    url = os.getenv("TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Requires TEST_POSTGRES_URL")
    monkeypatch.setenv("TASK_QUEUE_KEY", Fernet.generate_key().decode())
    monkeypatch.setattr(resume_service, "STORAGE_DIRECTORY", tmp_path)
    schema = "tasks_" + uuid4().hex
    engine = create_engine(url, execution_options={"schema_translate_map": {None: schema}})
    assert engine.dialect.name == "postgresql"
    with engine.begin() as conn:
        conn.execute(CreateSchema(schema))
        Base.metadata.create_all(conn)
    try:
        def session():
            with Session(engine) as db:
                yield db
        monkeypatch.setitem(app.dependency_overrides, get_db, session)
        now = tasks.now()
        tokens = []
        with Session(engine) as db, db.begin():
            for uid in (1, 2):
                user = User(id=uid, name="Test", email=f"{uid}@example.org", verified_at=now)
                db.add(user)
                db.flush()
                db.add(LoginSession(id=str(uid), user_id=uid, created=now, last_used=now,
                                    expires=now+600, device="test"))
                tokens.append({"Authorization": "Bearer " + create_access_token(user, str(uid))})
                name = uuid4().hex + ".docx"
                doc = Document()
                doc.add_paragraph("Technical Skills\nPython, SQL")
                doc.save(tmp_path / name)
                db.add(Resume(user_id=uid, stored_filename=name,
                              content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                              original_filename="example.docx"))
        with TestClient(app) as client:
            yield engine, client, tokens
    finally:
        with engine.begin() as conn:
            conn.execute(DropSchema(schema, cascade=True))
        engine.dispose()


def claim(engine):
    with Session(engine) as db, db.begin():
        return tasks.claim(db)


@pytest.mark.integration
def test_analysis_result_and_scope(queue):
    engine, client, (owner, other) = queue
    with Session(engine) as db:
        filename = db.get(Resume, 1).stored_filename
    data = dict(kind="analysis", filename=filename)
    assert client.post("/tasks", json=data).status_code == 401
    assert client.post("/tasks", json=data, headers=other).status_code == 403
    def submit():
        return client.post("/tasks", json=data, headers=owner).json()["id"]
    tid = submit()
    assert submit() == tid
    path = "/tasks/" + tid
    assert client.delete(path, headers=other).status_code == 404
    assert client.get(path, headers=other).status_code == 404
    assert client.get("/tasks", headers=other).json() == []
    assert claim(engine)[:2] == (tid, 1)
    assert client.delete(path, headers=owner).status_code == 409
    worker.execute(tid, 1, engine)
    response = client.get(path, headers=owner).json()
    assert response["state"] == "completed", response
    assert "Python" in str(response["result"])
    with Session(engine) as db:
        row = db.get(tasks.Task, tid)
        assert not row.payload and "Python" not in row.result
    pending = submit()
    assert client.delete("/tasks/"+pending, headers=owner).json()["state"] == "cancelled"
    assert not claim(engine)


@pytest.mark.integration
def test_recovery_scheduling_isolation_and_revocation(queue):
    engine, client, headers = queue
    def submit(uid, delay=0):
        data = dict(kind="discovery", resource=uid, delay=delay, options={"custom_query":"Python"})
        return client.post("/tasks", json=data, headers=headers[uid-1]).json()["id"]
    submit(1, 300)
    assert not claim(engine)
    first = submit(1)
    assert claim(engine)[0] == first
    second = submit(2)
    assert claim(engine)[0] == second
    assert not claim(engine)
    with Session(engine) as db, db.begin():
        db.get(tasks.Task, first).due = tasks.now()-1
        db.flush()
        tasks.sweep(db)
    assert client.get("/tasks/"+first, headers=headers[0]).json()["state"] == "retrying"
    with Session(engine) as db, db.begin():
        db.get(tasks.Task, first).due = tasks.now()
        db.get(LoginSession, "1").revoked = tasks.now()
    assert claim(engine)[:2] == (first, 2)
    worker.execute(first, 1, engine)
    worker.execute(first, 2, engine)
    with Session(engine) as db:
        assert db.get(tasks.Task, first).state == "failed"

@pytest.mark.integration
def test_email_outbox_and_retry(queue, monkeypatch):
    from app.services import auth_service, email_service
    engine, client, headers = queue
    with Session(engine) as db:
        auth_service.issue_link(db, db.get(User, 1), "reset", lambda *_: pytest.fail("inline mail"))
    assert client.get("/tasks", headers=headers[0]).json() == []
    tid, attempt, _ = claim(engine)
    assert client.get("/tasks/"+tid, headers=headers[0]).status_code == 404
    sent = []
    def send(*args):
        sent.append(args)
        if len(sent) == 1:
            raise email_service.DeliveryError("private error")
    monkeypatch.setattr(email_service, "send_action", send)
    worker.execute(tid, attempt, engine)
    with Session(engine) as db, db.begin():
        row = db.get(tasks.Task, tid)
        assert row.state == "retrying" and "private" not in row.error
        assert sent[0][2] not in row.payload
        row.due = tasks.now()
    assert claim(engine)[:2] == (tid, 2)
    worker.execute(tid, 2, engine)
    assert sent[0] == sent[1]
    with Session(engine) as db:
        row = db.get(tasks.Task, tid)
        assert row.state == "completed" and not row.payload and not row.result


@pytest.mark.integration
def test_independent_worker_process(queue):
    import subprocess
    import sys
    from sqlalchemy.engine import make_url
    engine, client, headers = queue
    # Use a real DOCX in storage shared with the new interpreter via an isolated working directory.
    schema = engine.get_execution_options()["schema_translate_map"][None]
    url = make_url(os.environ["TEST_POSTGRES_URL"]).update_query_dict({"options": "-csearch_path=" + schema})
    with Session(engine) as db:
        filename = db.get(Resume, 1).stored_filename
    job = client.post("/tasks", headers=headers[0], json=dict(kind="analysis", filename=filename)).json()
    env = dict(os.environ, DATABASE_URL=url.render_as_string(hide_password=False),
               RESUME_DIRECTORY=str(resume_service.STORAGE_DIRECTORY), DOCUMENT_STORAGE="local")
    subprocess.run([sys.executable, "-m", "app.worker", "--once"], check=True, timeout=120,
                   env=env)
    result = client.get("/tasks/"+job["id"], headers=headers[0]).json()
    assert result["state"] == "completed", result


@pytest.mark.integration
def test_parallel_claims_across_200_owners(queue):
    """Exercise real claim contention independently of external provider quotas."""
    from concurrent.futures import ThreadPoolExecutor
    engine, _, _ = queue
    with Session(engine) as db, db.begin():
        for uid in range(3, 203):
            db.add(User(id=uid, name="Test", email=f"{uid}@example.org"))
        db.flush()
        for uid in range(3, 203):
            tasks.add(db, uid, "assessment", worker.seal({"test": uid}))
            tasks.add(db, uid, "assessment", worker.seal({"test": uid}))
    def drain():
        claimed = []
        while job := claim(engine):
            claimed.append(job[0])
        return claimed
    with ThreadPoolExecutor(max_workers=8) as pool:
        ids = [tid for group in pool.map(lambda _: drain(), range(8)) for tid in group]
    assert len(ids) == len(set(ids)) == 200
    with Session(engine) as db:
        from sqlalchemy import select
        owners = db.scalars(select(tasks.Task.owner).where(tasks.Task.state == "processing")).all()
        assert len(owners) == len(set(owners)) == 200


@pytest.mark.integration
def test_configured_account_quotas_and_admin(queue, monkeypatch):
    engine, client, (owner, other) = queue
    monkeypatch.setenv("USAGE_ADMIN_IDS", "2")
    monkeypatch.setenv("USAGE_PLANS", '{"free":{"analyses":1},"campus":{"analyses":15}}')
    monkeypatch.setenv("USAGE_USD_PER_UNIT", '{"analyses":0.02}')
    assert client.get("/me/usage").status_code == 401
    assert client.get("/admin/usage", headers=owner).status_code == 403
    path = "/admin/usage/1"
    assert client.put(path, json={"plan":"campus"}, headers=owner).status_code == 403
    assert client.put(path, json={"plan":"unknown"}, headers=other).status_code == 422
    with Session(engine) as db:
        filename = db.get(Resume, 1).stored_filename
    data = dict(kind="analysis", filename=filename)
    def credits():
        return client.get("/me/usage", headers=owner).json()["metrics"]["analyses"]
    response = client.post("/tasks", json=data, headers=owner)
    assert response.status_code == 202
    assert credits() == {"used": 0, "reserved": 1, "limit": 1}
    assert client.get(f"/resume/{filename}/analysis", headers=owner).status_code == 429
    assert client.delete("/tasks/"+response.json()["id"], headers=owner).status_code == 200
    assert credits()["reserved"] == 0
    client.post("/tasks", json=data, headers=owner)
    tid, attempt, _ = claim(engine)
    with Session(engine) as db, db.begin():
        row = db.get(tasks.Task, tid)
        row.due = tasks.now()-1
        db.flush()
        tasks.sweep(db)
        row.due = tasks.now()
    assert claim(engine)[:2] == (tid, attempt+1)
    worker.execute(tid, attempt+1, engine)
    assert credits() == {"used": 1, "reserved": 0, "limit": 1}
    assert client.post("/tasks", json=data, headers=owner).status_code == 429
    assert client.put(path, json={"plan":"campus"}, headers=other).status_code == 200
    assert credits() == {"used": 1, "reserved": 0, "limit": 15}
    report = client.get("/admin/usage?user_id=1", headers=other)
    assert report.status_code == 200
    assert report.json()["users"][0]["cost_micros"] == 20000
    assert filename not in report.text and "@example" not in report.text


@pytest.mark.integration
def test_shared_rate_and_concurrent_reservations(queue, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from app.services import usage
    engine, client, (owner, other) = queue
    from types import SimpleNamespace
    start = tasks.now()
    monkeypatch.setattr(usage, "time", SimpleNamespace(time=lambda: start))
    monkeypatch.setenv("USAGE_PLANS", '{"free":{"rpm":1,"interviews":2}}')
    data = dict(kind="discovery", resource=1)
    assert client.post("/tasks", json=data, headers=owner).status_code == 202
    response = client.post("/tasks", json=data, headers=owner)
    assert response.status_code == 429 and "Retry-After" in response.headers
    assert client.get("/tasks", headers=owner).status_code == 200
    assert client.post("/tasks", json=dict(kind="discovery", resource=2), headers=other).status_code == 202
    def reserve(_):
        try:
            with Session(engine) as db, db.begin():
                usage.reserve(db, 1, "interviews")
            return True
        except usage.Limited:
            return False
    with ThreadPoolExecutor(max_workers=8) as pool:
        assert sum(pool.map(reserve, range(20))) == 2


@pytest.mark.integration
def test_model_cost_and_unknown_counts(queue, monkeypatch):
    from io import BytesIO
    from app.services import usage, privacy_service
    from app.services.llm import router_generator as router
    engine, client, (owner, other) = queue
    monkeypatch.setenv("USAGE_ADMIN_IDS", "2")
    monkeypatch.setenv("AI_ROLES_PROVIDERS", "groq")
    monkeypatch.setenv("GROQ_API_KEY", "dummy")
    monkeypatch.setenv("AI_ROLES_GROQ_MODEL", "test")
    monkeypatch.setenv("AI_USD_PER_MILLION", '{"groq/test":{"input":2,"output":5}}')
    replies = iter([b'{"choices":[{"message":{"content":"hello"}}],"usage":{"prompt_tokens":10,"completion_tokens":3}}',
                    b'{"choices":[{"message":{"content":"hello"}}]}'])
    monkeypatch.setattr(router, "open_provider", lambda *a, **kw: BytesIO(next(replies)))
    token = privacy_service.identity.set((1, "1", engine, False))
    try:
        for _ in range(2):
            assert router.get_generation_provider("roles").generate("hello", "private question") == "hello"
        monkeypatch.setenv("USAGE_PLANS", '{"free":{"tokens":1}}')
        with pytest.raises(usage.Limited):
            router.get_generation_provider("roles").generate("hello", "no request")
    finally:
        privacy_service.identity.reset(token)
    response = client.get("/admin/usage", headers=other)
    row = response.json()["breakdown"][0]
    assert (row["input_tokens"], row["output_tokens"], row["cost_micros"]) == (10, 3, 35)
    assert row["events"] == 2 and row["unpriced"] == 1
    assert "private question" not in response.text


@pytest.mark.integration
def test_storage_budget_versions_and_erasure(queue, monkeypatch):
    engine, client, (owner, _) = queue
    with Session(engine) as db:
        name = db.get(Resume, 1).stored_filename
    data = (resume_service.STORAGE_DIRECTORY / name).read_bytes()
    monkeypatch.setenv("USAGE_PLANS", '{"free":{"storage_bytes":' + str(2*len(data)) + '}}')
    files = {"file": ("cv.docx", data, resume_service.ALLOWED_CONTENT_TYPES[".docx"])}
    upload = client.post("/me/documents/1/versions", headers=owner, files=files)
    assert upload.status_code == 201, upload.text
    report = client.get("/me/usage", headers=owner).json()
    assert report["metrics"]["storage_bytes"]["used"] == 2*len(data)
    assert not report["missing_sizes"]
    assert client.post("/resume", headers=owner, files=files).status_code == 429
    assert client.post("/tasks", headers=owner, json=dict(kind="analysis", filename=name)).status_code == 202
    assert client.delete("/me/documents/1", headers=owner).status_code == 204
    report = client.get("/me/usage", headers=owner).json()["metrics"]
    assert report["analyses"]["reserved"] == 0
    assert report["storage_bytes"]["used"] == len(data)


@pytest.mark.integration
def test_meter_failure_release_and_speech_preflight(queue, monkeypatch):
    from io import BytesIO
    from types import SimpleNamespace
    from app.services import usage, privacy_service, interview_speech_service as speech
    engine, client, (owner, _) = queue
    monkeypatch.setenv("USAGE_PLANS", '{"free":{"speech_seconds":8,"executions":1}}')
    monkeypatch.setenv("DEEPGRAM_API_KEY", "test")
    calls = []
    def transcribe(*args):
        calls.append(True)
        return {"metadata":{"duration":3.4}, "results":{"channels":[{"alternatives":[
            {"transcript":"test","words":[]}]}]}}
    monkeypatch.setattr(speech, "post_json", transcribe)
    monkeypatch.setattr(speech, "recording_seconds", lambda *_: 5)
    token = privacy_service.identity.set((1, "1", engine, False))
    try:
        with pytest.raises(ValueError):
            with usage.meter("executions"):
                raise ValueError
        with usage.meter("executions"):
            pass
        with pytest.raises(usage.Limited):
            with usage.meter("executions"):
                pytest.fail("quota bypassed")
        speech.transcribe(SimpleNamespace(content_type="audio/webm", file=BytesIO(b"sample")))
        with pytest.raises(usage.Limited):
            speech.transcribe(SimpleNamespace(content_type="audio/webm", file=BytesIO(b"sample")))
    finally:
        privacy_service.identity.reset(token)
    assert len(calls) == 1
    result = client.get("/me/usage", headers=owner).json()["metrics"]
    assert result["speech_seconds"]["used"] == 4 and result["executions"]["used"] == 1
