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
            command.upgrade(config, "head")
            fields = inspect(conn).get_columns("interview_blueprints")
            assert next(c for c in fields if c["name"] == "job_id")["nullable"]

            def isolated_session():
                with Session(conn, join_transaction_mode="create_savepoint") as session:
                    yield session

            monkeypatch.setitem(app.dependency_overrides, get_db, isolated_session)
            with TestClient(app) as client:
                for first in (True, False):
                    response = client.post("/auth/register", json={
                        "name": "Owner" if first else "Other",
                        "email": uuid4().hex + "@example.org", "password": uuid4().hex,
                    })
                    assert response.status_code == 201
                    client.headers["Authorization"] = "Bearer " + response.json()["access_token"]
                    if first:
                        uid = response.json()["user"]["id"]
                        monkeypatch.setenv("JOB_PUBLISHER_USER_IDS", str(uid))
                        doc = Document()
                        doc.add_paragraph("Technical Skills\nPython, SQL")
                        data = io.BytesIO()
                        doc.save(data)
                        file = ("resume.docx", data.getvalue(), resume_service.ALLOWED_CONTENT_TYPES[".docx"])
                        upload = client.post("/resume", files={"file": file})
                        assert upload.status_code == 200
                        filename = upload.json()["stored_filename"]
                    path = f"/resume/{filename}/analysis"
                    assert client.get(path).status_code == (200 if first else 403)
                    assert ("Python" in client.get("/profile").json()["skills"]) == first
                    if first:
                        assert client.get(path).status_code == 200
                        assert conn.scalar(text("SELECT count(*) FROM resume_analysis")) == 1
                    job = {"title": "Developer", "source": "manual", "description": "Python"}
                    assert client.post("/jobs", json=job).status_code == (201 if first else 403)
                    for resource in ["applications", "learning-preferences", "resumes"]:
                        result = client.get(f"/users/{uid}/{resource}")
                        assert result.status_code == (200 if first else 403)
            assert tx.is_active
        finally:
            tx.rollback()
    engine.dispose()
