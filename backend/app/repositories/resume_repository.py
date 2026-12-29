from uuid import uuid4

from sqlalchemy import select, func, or_
from sqlalchemy.orm import Session

from app.models.resume import Resume


class StaleVersion(ValueError):
    pass


class ResumeRepository:
    """Database operations for the Resume model."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def next_version(self, uid, rid):
        if rid is None:
            return uuid4().hex, 1
        previous = self.session.scalar(select(Resume).where(Resume.id == rid,
            Resume.user_id == uid).execution_options(populate_existing=True).with_for_update())
        if not previous:
            raise StaleVersion()
        if not previous.series:
            previous.series = uuid4().hex
        elif previous.version != self.session.scalar(select(func.max(Resume.version)).where(
                Resume.user_id == uid, Resume.series == previous.series)):
            raise StaleVersion()
        return previous.series, previous.version + 1

    def create(
        self,
        user_id: int,
        original_filename: str,
        stored_filename: str,
        content_type: str,
        provider: str, series: str, version: int,
    ) -> Resume:
        """Flush inside the upload transaction."""
        resume = Resume(
            user_id=user_id,
            original_filename=original_filename,
            stored_filename=stored_filename,
            content_type=content_type, storage_backend=provider, series=series, version=version,
        )

        self.session.add(resume)

        self.session.flush()
        return resume

    def get_by_id(self, resume_id: int) -> Resume | None:
        """Return a resume by ID, if one exists."""
        statement = select(Resume).where(Resume.id == resume_id)
        return self.session.scalar(statement)

    def get_by_user_id(self, user_id: int, versions=False) -> list[Resume]:
        """Return all resumes belonging to a user."""
        if versions:
            return list(self.session.scalars(select(Resume).where(Resume.user_id == user_id).order_by(Resume.id.desc())))
        latest = select(func.max(Resume.id)).where(
            Resume.user_id == user_id).group_by(Resume.series)
        statement = (
            select(Resume)
            .where(or_(Resume.series.is_(None), Resume.id.in_(latest)))
            .where(Resume.user_id == user_id)
            .order_by(Resume.id)
        )

        return list(self.session.scalars(statement).all())

    def get_by_stored_filename(
        self,
        stored_filename: str,
    ) -> Resume | None:
        """Return a resume by its generated stored filename."""
        statement = select(Resume).where(
            Resume.stored_filename == stored_filename
        )
        return self.session.scalar(statement)