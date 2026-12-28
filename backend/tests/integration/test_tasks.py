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
                db.add(Resume(id=uid, user_id=uid, stored_filename=name,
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
