"""Private immutable blobs. Only return bytes to an authorized application caller."""
import logging
import os
import re
from pathlib import Path
from typing import Protocol
from urllib.request import Request

import cloudinary.uploader
import cloudinary.utils
from sqlalchemy import select

from app.core.outbound import open_provider
from app.models.privacy import PendingRemoval
from app.models.resume import Resume
from app.repositories.auth_repository import current_time

logger = logging.getLogger(__name__)
MAX_BYTES = 10 * 1024 * 1024


class StorageError(RuntimeError):
    pass


class MissingDocument(StorageError):
    pass


class Storage(Protocol):
    def put(self, key: str, source: Path) -> None: ...
    def read(self, key: str) -> bytes: ...
    def remove(self, key: str) -> None: ...


def selected():
    configured = os.getenv("DOCUMENT_STORAGE", "").strip()
    if configured:
        return configured
    if os.getenv("CLOUDINARY_CLOUD_NAME") or os.getenv("CAREERLENS_ENV", "development") != "development":
        return "cloudinary"
    return "local"


def validate_key(key):
    if not re.fullmatch(r"[a-f0-9]{32}\.(pdf|docx)", key):
        raise StorageError("Invalid document identifier.")


class Local:
    def path(self, key):
        from app.services.resume_service import STORAGE_DIRECTORY
        # Legacy installations used simple basenames before UUID keys.
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,245}\.(?:pdf|docx)", key, re.I):
            raise StorageError("Invalid document identifier.")
        path = STORAGE_DIRECTORY / key
        if path.is_symlink():
            raise StorageError("Invalid document path.")
        return path

    def put(self, key, source):
        path = self.path(key)
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with path.open("xb") as stream:
            stream.write(source.read_bytes())

    def read(self, key):
        with self.path(key).open("rb") as stream:
            return stream.read(MAX_BYTES + 1)

    def remove(self, key):
        self.path(key).unlink(missing_ok=True)


class Cloudinary:
    def options(self, key):
        validate_key(key)
        settings = {name: os.getenv("CLOUDINARY_" + name.upper(), "").strip()
                    for name in ("cloud_name", "api_key", "api_secret")}
        if not all(settings.values()) or not re.fullmatch(r"[\w-]+", settings["cloud_name"]):
            raise StorageError("Cloud storage is unavailable.")
        return dict(**settings, resource_type="raw", type="authenticated", secure=True,
                    signature_algorithm="sha256", timeout=30)

    def put(self, key, source):
        public_id = "careerlens/resumes/" + key
        result = cloudinary.uploader.upload(str(source), public_id=public_id,
            overwrite=False, use_filename=False, **self.options(key))
        if (result.get("public_id") != public_id or result.get("type") != "authenticated"
                or result.get("resource_type") != "raw" or result.get("existing")
                or result.get("bytes") != source.stat().st_size):
            raise StorageError("Unexpected upload result.")

    def read(self, key):
        url, _ = cloudinary.utils.cloudinary_url("careerlens/resumes/" + key,
            sign_url=True, **self.options(key))
        if not url.startswith("https://res.cloudinary.com/") or "/raw/authenticated/s--" not in url:
            raise StorageError("Invalid signed delivery configuration.")
        with open_provider(Request(url), timeout=30) as response:
            return response.read(MAX_BYTES + 1)

    def remove(self, key):
        result = cloudinary.uploader.destroy("careerlens/resumes/" + key,
            invalidate=True, **self.options(key))
        if result.get("result") not in {"ok", "not found"}:
            raise StorageError("Removal unconfirmed.")


PROVIDERS: dict[str, Storage] = {"local": Local(), "cloudinary": Cloudinary()}


def transfer(provider, operation, key, *args):
    try:
        if provider != "local" or operation == "put":
            validate_key(key)
        result = getattr(PROVIDERS[provider], operation)(key, *args)
        if operation == "read" and not 0 < len(result) <= MAX_BYTES:
            raise ValueError
        return result
    except FileNotFoundError:
        raise MissingDocument("Document unavailable.") from None
    except Exception:
        raise StorageError("Private document storage is unavailable. Please retry.") from None


def reserve(db, provider, key):
    adapter = PROVIDERS.get(provider)
    if adapter is None:
        raise StorageError("Unknown document storage backend.")
    validate_key(key)
    if isinstance(adapter, Cloudinary):
        adapter.options(key)
    # Commit the compensating operation before contacting remote storage.
    ticket = PendingRemoval(key=key, provider=provider, due=current_time() + 3600)
    db.add(ticket)
    db.commit()
    return ticket


def drain(db, *, target=None, limit=20):
    """Idempotent worker. Never remove a referenced object, even after an ambiguous commit."""
    for _ in range(limit):
        query = select(PendingRemoval)
        if target:
            query = query.where(PendingRemoval.key == target[0], PendingRemoval.provider == target[1])
        else:
            query = query.where(PendingRemoval.due <= current_time())
        item = db.scalar(query.order_by(PendingRemoval.due).limit(1).with_for_update(skip_locked=True))
        if item is None:
            db.rollback()
            break
        referenced = db.scalar(select(Resume.id).where(Resume.stored_filename == item.key,
                                                       Resume.storage_backend == item.provider))
        try:
            if not referenced:
                transfer(item.provider, "remove", item.key)
            db.delete(item)
        except StorageError:
            item.due = current_time() + 300
            logger.warning("Private document removal queued for retry.")
        db.commit()
        if target:
            break


def compensate(db, key, provider):
    db.rollback()
    try:
        drain(db, target=(key, provider))
    except Exception:
        db.rollback()
        logger.error("Document cleanup deferred to the maintenance worker.")
