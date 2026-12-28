import os
from io import BytesIO
from urllib.error import URLError
from urllib.request import Request
from uuid import uuid4

import pytest
from docx import Document
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.models.auth import LoginSession
from app.models.privacy import Privacy, PendingRemoval
from app.models.resume import Resume
from app.models.user import User
from app.models.usage import Entitlement
from app.repositories.auth_repository import current_time
from app.services import document_storage as storage, privacy_service as privacy, resume_service


@pytest.fixture
def database():
    engine = create_engine("sqlite://")
    for model in (User, LoginSession, Privacy, PendingRemoval, Resume, Entitlement):
        model.__table__.create(engine)
    with Session(engine) as db:
        now = current_time()
        db.add(User(id=1, email="test@example.org", name="Test", verified_at=now))
        db.add(LoginSession(id="one", user_id=1, device="test", created=now, last_used=now, expires=now+300))
        db.commit()
        yield db
    engine.dispose()


def test_cloudinary_authenticated_raw_and_no_unsigned_delivery(monkeypatch, tmp_path):
    for field in ("CLOUDINARY_API_SECRET", "CLOUDINARY_API_KEY", "CLOUDINARY_CLOUD_NAME"):
        monkeypatch.setenv(field, "example")
    path = tmp_path / (uuid4().hex + ".docx")
    Document().save(path)
    calls = []

    def upload(source, **options):
        calls.append(options)
        return {**options, "bytes": path.stat().st_size}

    def download(request, timeout):
        assert "/raw/authenticated/s--" in request.full_url
        assert request.full_url.endswith("/careerlens/resumes/" + path.name)
        return BytesIO(path.read_bytes())

    monkeypatch.setattr(storage.cloudinary.uploader, "upload", upload)
    monkeypatch.setattr(storage, "open_provider", download)
    monkeypatch.setattr(storage.cloudinary.uploader, "destroy",
                        lambda key, **options: calls.append(options) or {"result": "ok"})
    storage.transfer("cloudinary", "put", path.name, path)
    assert storage.transfer("cloudinary", "read", path.name) == path.read_bytes()
    storage.transfer("cloudinary", "remove", path.name)
    assert calls[0]["overwrite"] is False and calls[1]["invalidate"]
    assert all(c["type"] == "authenticated" and c["resource_type"] == "raw" for c in calls)
    with pytest.raises(storage.StorageError):
        storage.transfer("cloudinary", "remove", "../" + path.name)
    monkeypatch.delenv("CLOUDINARY_API_SECRET")
    with pytest.raises(storage.StorageError):
        storage.transfer("cloudinary", "put", path.name, path)


def test_failed_publication_and_retry(database, tmp_path, monkeypatch):
    db = database
    path = tmp_path / (uuid4().hex + ".docx")
    Document().save(path)
    blobs = set()

    class Offline:
        def put(self, key, source):
            blobs.add(key)

        def remove(self, key):
            raise RuntimeError("secret")

    monkeypatch.setitem(storage.PROVIDERS, "cloudinary", Offline())
    from app.repositories.resume_repository import ResumeRepository

    def fail(*args):
        raise RuntimeError("commit failed")

    monkeypatch.setattr(ResumeRepository, "create", fail)
    with pytest.raises(RuntimeError, match="commit failed"):
        resume_service._publish(db, 1, "cv.docx", "docx", "cloudinary", path, None)
    ticket = db.get(PendingRemoval, (path.name, "cloudinary"))
    assert ticket and path.name in blobs
    ticket.due = 0
    db.commit()
    monkeypatch.setattr(storage.PROVIDERS["cloudinary"], "remove", blobs.remove)
    storage.drain(db)
    assert not blobs and not db.get(PendingRemoval, (path.name, "cloudinary"))


def test_external_consent_scope_expiry_and_revocation(database, monkeypatch):
    db = database
    req = Request("https://model.example.org/generate")
    monkeypatch.setattr(privacy, "open_provider", lambda *args, **kwargs: "allowed")
    with pytest.raises(URLError):
        privacy.open_model(req, 1)
    context = privacy.identity.set((1, "one", db.get_bind(), True))
    try:
        assert privacy.open_model(Request("http://127.0.0.1:11434"), 1) == "allowed"
        choices = dict(external_ai=True, repository_ai=False, audio=False, retention_days=0)
        privacy.update(db, 1, choices)
        with pytest.raises(URLError):
            privacy.open_model(req, 1)
        privacy.update(db, 1, {**choices, "repository_ai": True})
        assert privacy.open_model(req, 1) == "allowed"
        db.get(Privacy, 1).expires = 1
        db.commit()
        with pytest.raises(URLError):
            privacy.open_model(req, 1)
        privacy.update(db, 1, {**choices, "repository_ai": True})
        db.get(LoginSession, "one").revoked = current_time()
        db.commit()
        with pytest.raises(URLError):
            privacy.open_model(req, 1)
    finally:
        privacy.identity.reset(context)


@pytest.mark.integration
def test_live_cloudinary_document(tmp_path):
    if os.getenv("RUN_CLOUDINARY_INTEGRATION") != "1":
        pytest.skip("Opt in with a dedicated Cloudinary account.")
    path = tmp_path / (uuid4().hex + ".docx")
    document = Document()
    document.add_paragraph("CareerLens private storage integration check")
    document.save(path)
    try:
        storage.transfer("cloudinary", "put", path.name, path)
        assert storage.transfer("cloudinary", "read", path.name) == path.read_bytes()
    finally:
        storage.transfer("cloudinary", "remove", path.name)


def test_missing_legacy_and_invalid_configuration_do_not_queue_deletions(database, tmp_path, monkeypatch):
    monkeypatch.setattr(resume_service, "STORAGE_DIRECTORY", tmp_path)
    with pytest.raises(storage.MissingDocument):
        storage.transfer("local", "read", "old-resume.pdf")
    with pytest.raises(storage.StorageError):
        storage.transfer("local", "read", "../old-resume.pdf")
    monkeypatch.delenv("CLOUDINARY_API_SECRET", raising=False)
    for provider in ("cloudinary", "unknown"):
        with pytest.raises(storage.StorageError):
            storage.reserve(database, provider, uuid4().hex + ".pdf")
    assert not database.new
