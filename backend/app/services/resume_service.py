import os
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED
from xml.etree import ElementTree

from docx import Document
from fastapi import UploadFile
from pypdf import PdfReader
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.models.resume import (
    Resume,
    ResumeTextResponse,
    ResumeUploadResponse,
)
from app.services import document_storage as storage
from app.repositories.auth_repository import locked_user
from app.repositories.resume_repository import ResumeRepository
from app.repositories.user_repository import UserRepository


STORAGE_DIRECTORY = Path(os.getenv("RESUME_DIRECTORY") or Path(__file__).resolve().parents[2] / "storage" / "resumes")
MAX_RESUME_BYTES = storage.MAX_BYTES

ALLOWED_CONTENT_TYPES = {
    ".pdf": "application/pdf",
    ".docx": (
        "application/vnd.openxmlformats-officedocument"
        ".wordprocessingml.document"
    ),
}


class UnsupportedResumeTypeError(ValueError):
    """Raised when an uploaded or stored file is unsupported."""


class ResumeNotFoundError(FileNotFoundError):
    """Raised when a stored resume cannot be found."""


class ResumeExtractionError(RuntimeError):
    """Raised when resume text cannot be extracted."""


class UserNotFoundError(LookupError):
    """Raised when a resume operation references a missing user."""


async def store_resume(
    upload_file: UploadFile,
    user_id: int,
    session: Session,
    replace_id: int | None = None,
) -> ResumeUploadResponse:
    """Store a resume file and create its database record."""
    user_repository = UserRepository(session)

    if user_repository.get_by_id(user_id) is None:
        raise UserNotFoundError("The specified user was not found.")

    original_filename = upload_file.filename
    content_type = upload_file.content_type

    if (not original_filename or len(original_filename) > 255 or not original_filename.isprintable()
            or any(c in original_filename for c in "/\\:")):
        raise UnsupportedResumeTypeError("A filename is required.")

    file_extension = Path(original_filename).suffix.lower()
    expected_content_type = ALLOWED_CONTENT_TYPES.get(file_extension)

    if expected_content_type is None:
        raise UnsupportedResumeTypeError(
            "Only PDF and DOCX resume files are supported."
        )

    if content_type != expected_content_type:
        raise UnsupportedResumeTypeError(
            f"Expected content type {expected_content_type}."
        )

    stored_filename = f"{uuid4().hex}{file_extension}"
    provider = storage.selected()
    try:
        with TemporaryDirectory() as directory:
            path = Path(directory) / stored_filename
            with path.open("xb") as output:
                while chunk := await upload_file.read(1024 * 1024):
                    if output.tell() + len(chunk) > MAX_RESUME_BYTES:
                        raise UnsupportedResumeTypeError("Resume files must not exceed 10 MB.")
                    output.write(chunk)
            await run_in_threadpool(_validate_document, path)
            return await run_in_threadpool(_publish, session, user_id, original_filename,
                                           content_type, provider, path, replace_id)
    finally:
        await upload_file.close()


def _publish(db, uid, filename, mime, provider, path, replace_id):
    key = path.name
    try:
        ticket = storage.reserve(db, provider, key)
    except Exception:
        db.rollback()
        raise
    try:
        if not locked_user(db, uid=uid):
            raise UserNotFoundError
        from app.services.usage import check_storage
        check_storage(db, uid, path.stat().st_size)
        storage.transfer(provider, "put", key, path)
        db.refresh(ticket, with_for_update=True)
        repo = ResumeRepository(db)
        series, version = repo.next_version(uid, replace_id)
        resume = repo.create(uid, filename, key, mime, provider, series, version)
        resume.size_bytes = path.stat().st_size
        response = ResumeUploadResponse(id=resume.id, original_filename=filename,
                                        content_type=mime, stored_filename=key)
        db.delete(ticket)
        db.commit()
        return response
    except BaseException:
        storage.compensate(db, key, provider)
        raise


def _matches_file_signature(file_extension: str, content: bytes) -> bool:
    if file_extension == ".pdf":
        return content.startswith(b"%PDF-")
    if file_extension == ".docx":
        return content.startswith(b"PK\x03\x04")
    return False


def _validate_document(path: Path) -> None:
    invalid = "The file is not a supported, readable PDF or DOCX resume."
    try:
        with path.open("rb") as stream:
            if path.stat().st_size > MAX_RESUME_BYTES or not _matches_file_signature(path.suffix, stream.read(8)):
                raise ValueError
            if path.suffix == ".pdf":
                reader = PdfReader(path)
                if reader.is_encrypted or not 1 <= len(reader.pages) <= 50:
                    raise ValueError
                return
        with ZipFile(path) as archive:
            entries = archive.infolist()
            names = {item.filename for item in entries}
            if (len(entries) > 512 or len(names) != len(entries)
                    or sum(item.file_size for item in entries) > 32 * 1024 * 1024
                    or not {"[Content_Types].xml", "_rels/.rels", "word/document.xml"} <= names):
                raise ValueError
            for item in entries:
                name = item.filename.lower()
                if (item.flag_bits & 1 or item.compress_type not in (ZIP_STORED, ZIP_DEFLATED)
                        or name.startswith("/") or "\\" in name or ":" in name or ".." in name.split("/")
                        or name.endswith(".bin") or name.startswith(("word/embeddings/", "word/activex/"))):
                    raise ValueError
                if name.endswith((".xml", ".rels")):
                    data = archive.read(item)
                    if b"\x00" in data or b"<!DOCTYPE" in data.upper():
                        raise ValueError
                    if name == "word/document.xml":
                        root = ElementTree.fromstring(data)
                        if root.tag != "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}document":
                            raise ValueError
            if archive.testzip() is not None:
                raise ValueError
        Document(path)  # Verify package relationships and the Word main content type.
    except Exception as error:
        raise UnsupportedResumeTypeError(invalid) from error


def get_resumes_by_user_id(
    user_id: int,
    session: Session,
    versions: bool = False,
) -> list[Resume]:
    """Return all resumes belonging to an existing user."""
    user_repository = UserRepository(session)

    if user_repository.get_by_id(user_id) is None:
        raise UserNotFoundError("The specified user was not found.")

    resume_repository = ResumeRepository(session)
    return resume_repository.get_by_user_id(user_id, versions=versions)


def _extract_pdf_text(resume_path: Path) -> str:
    reader = PdfReader(resume_path)
    return "\n".join(
        page.extract_text() or ""
        for page in reader.pages
    ).strip()


def _extract_docx_text(resume_path: Path) -> str:
    document = Document(resume_path)
    return "\n".join(
        paragraph.text
        for paragraph in document.paragraphs
    ).strip()


def extract_resume_text(stored_filename: str, provider: str = "local") -> ResumeTextResponse:
    """Extract raw text from an already-stored PDF or DOCX resume."""
    data = storage.transfer(provider, "read", stored_filename)
    with TemporaryDirectory() as folder:
        path = Path(folder) / stored_filename
        path.write_bytes(data)
        return _extract_validated(path, stored_filename)


def _extract_validated(resume_path, stored_filename):
    _validate_document(resume_path)
    try:
        if resume_path.suffix.lower() == ".pdf":
            text = _extract_pdf_text(resume_path)
        else:
            text = _extract_docx_text(resume_path)
        if len(text) > 500_000:
            raise ValueError
    except Exception as error:
        raise ResumeExtractionError(
            "The resume text could not be extracted."
        ) from error

    return ResumeTextResponse(
        stored_filename=stored_filename,
        text=text,
    )
