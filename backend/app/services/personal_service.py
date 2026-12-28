import asyncio
import logging
from contextlib import asynccontextmanager, suppress
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.models.privacy import Privacy
from app.models.resume import Resume
from app.repositories.auth_repository import locked_user
from app.repositories.personal_repository import erase_documents
from app.services import document_storage as storage


def documents(db, uid):
    rows = db.scalars(select(Resume).where(Resume.user_id == uid).order_by(Resume.id.desc()))
    seen = set()
    result = []
    for row in rows:
        group = row.series or row.stored_filename
        result.append(dict(id=row.id, filename=row.original_filename, created=row.created_at,
                           version=row.version, series=group, current=group not in seen,
                           storage=row.storage_backend))
        seen.add(group)
    return result


def remove(db, uid, rid):
    locked_user(db, uid=uid)
    erase_documents(db, uid, rid)
    db.commit()
    storage.drain(db)


def maintain(db):
    now = datetime.now(UTC)
    owners = db.scalars(select(Privacy.user_id).where(Privacy.retention_days > 0)).all()
    for uid in owners:
        locked_user(db, uid=uid)
        policy = db.get(Privacy, uid, populate_existing=True)
        if policy and policy.retention_days:
            cutoff = now - timedelta(days=policy.retention_days)
            expired = db.scalars(select(Resume.id).where(
                Resume.user_id == uid, Resume.created_at <= cutoff)).all()
            for rid in expired:
                erase_documents(db, uid, rid)
        db.commit()
    storage.drain(db, limit=500)


def migrate(db, rid):
    """Check an immutable copy before switching the database pointer."""
    from pathlib import Path
    from uuid import uuid4
    from tempfile import TemporaryDirectory
    from app.models.privacy import PendingRemoval
    from app.repositories.auth_repository import current_time
    from app.services.resume_service import _validate_document

    row = db.get(Resume, rid)
    if not row or row.storage_backend != "local":
        return
    original, uid = row.stored_filename, row.user_id
    data = storage.transfer("local", "read", original)
    key = uuid4().hex + Path(original).suffix.lower()
    ticket = storage.reserve(db, "cloudinary", key)
    try:
        with TemporaryDirectory() as folder:
            path = Path(folder) / key
            path.write_bytes(data)
            _validate_document(path)
            storage.transfer("cloudinary", "put", key, path)
            if storage.transfer("cloudinary", "read", key) != data:
                raise storage.StorageError("Document verification failed.")
        locked_user(db, uid=uid)
        db.refresh(ticket, with_for_update=True)
        db.refresh(row, with_for_update=True)
        if row.storage_backend != "local" or row.stored_filename != original:
            raise storage.StorageError("Document changed during migration.")
        row.size_bytes = len(data)
        row.storage_backend = "cloudinary"
        row.stored_filename = key
        db.add(PendingRemoval(key=original, provider="local", due=current_time()))
        db.delete(ticket)
        db.commit()
    except Exception:
        storage.compensate(db, key, "cloudinary")
        raise


def _maintain_once():
    from app.core.database import SessionLocal
    with SessionLocal() as session:
        maintain(session)


@asynccontextmanager
async def maintenance_lifespan(app):
    async def worker():
        while True:
            await asyncio.sleep(300)
            try:
                await asyncio.to_thread(_maintain_once)
            except Exception:
                logging.getLogger(__name__).error("Document maintenance failed. Retrying in five minutes.")

    task = asyncio.create_task(worker())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


if __name__ == "__main__":
    import argparse
    import app.core.init_db  # noqa: F401
    from app.core.database import SessionLocal

    parser = argparse.ArgumentParser()
    parser.add_argument("operation", choices=["maintain", "migrate", "measure"])
    with SessionLocal() as session:
        missing = 0
        operation = parser.parse_args().operation
        if operation == "measure":
            ids = session.scalars(select(Resume.id).where(Resume.size_bytes.is_(None))).all()
            for rid in ids:
                row = session.get(Resume, rid)
                if row:
                    try:
                        row.size_bytes = len(storage.transfer(row.storage_backend, "read", row.stored_filename))
                        session.commit()
                    except storage.MissingDocument:
                        session.rollback()
                        missing += 1
            if missing:
                raise SystemExit(f"{missing} originals missing. Check private storage.")
            raise SystemExit(0)
        if operation == "migrate":
            for item in session.scalars(select(Resume.id).where(Resume.storage_backend == "local")).all():
                try:
                    migrate(session, item)
                except storage.MissingDocument:
                    session.rollback()
                    missing += 1
        maintain(session)
        if missing:
            raise SystemExit(f"{missing} local originals missing. Restore or replace them before redeployment.")
