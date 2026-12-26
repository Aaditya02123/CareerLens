from pathlib import Path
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
from app.repositories.resume_repository import ResumeRepository
from app.repositories.user_repository import UserRepository


STORAGE_DIRECTORY = (
    Path(__file__).resolve().parents[2] / "storage" / "resumes"
)
MAX_RESUME_BYTES = 10 * 1024 * 1024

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

    STORAGE_DIRECTORY.mkdir(parents=True, exist_ok=True)

    stored_filename = f"{uuid4().hex}{file_extension}"
    destination = STORAGE_DIRECTORY / stored_filename
    bytes_written = 0
    created = False
    try:
        with destination.open("xb") as output_file:
            created = True
            while chunk := await upload_file.read(1024 * 1024):
                bytes_written += len(chunk)
                if bytes_written > MAX_RESUME_BYTES:
                    raise UnsupportedResumeTypeError("Resume files must not exceed 10 MB.")
                output_file.write(chunk)
        await run_in_threadpool(_validate_document, destination)
        resume = ResumeRepository(session).create(
            user_id=user_id,
            original_filename=original_filename,
            stored_filename=stored_filename,
            content_type=content_type,
        )
    except BaseException:
        if created:
            destination.unlink(missing_ok=True)
        raise
    finally:
        await upload_file.close()

    return ResumeUploadResponse(
        id=resume.id,
        original_filename=original_filename,
        content_type=content_type,
        stored_filename=stored_filename,
    )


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
) -> list[Resume]:
    """Return all resumes belonging to an existing user."""
    user_repository = UserRepository(session)

    if user_repository.get_by_id(user_id) is None:
        raise UserNotFoundError("The specified user was not found.")

    resume_repository = ResumeRepository(session)
    return resume_repository.get_by_user_id(user_id)


def _get_stored_resume_path(stored_filename: str) -> Path:
    """Resolve a stored filename safely inside the resume storage directory."""
    if not stored_filename:
        raise ResumeNotFoundError("A stored filename is required.")

    if Path(stored_filename).name != stored_filename:
        raise UnsupportedResumeTypeError("Invalid stored filename.")

    file_extension = Path(stored_filename).suffix.lower()

    if file_extension not in ALLOWED_CONTENT_TYPES:
        raise UnsupportedResumeTypeError(
            "Only stored PDF and DOCX resumes are supported."
        )

    storage_directory = STORAGE_DIRECTORY.resolve()
    resume_path = (storage_directory / stored_filename).resolve()

    try:
        resume_path.relative_to(storage_directory)
    except ValueError as error:
        raise UnsupportedResumeTypeError(
            "Invalid stored filename."
        ) from error

    if not resume_path.is_file():
        raise ResumeNotFoundError("The requested resume was not found.")

    return resume_path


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


def extract_resume_text(stored_filename: str) -> ResumeTextResponse:
    """Extract raw text from an already-stored PDF or DOCX resume."""
    resume_path = _get_stored_resume_path(stored_filename)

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
