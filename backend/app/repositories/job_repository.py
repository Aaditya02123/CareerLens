from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.jobs import Job


def current_listing():
    from datetime import datetime, timedelta, timezone
    cutoff = datetime.now(timezone.utc) - timedelta(days=14)
    return Job.is_active.is_(True) & (Job.search_query_tag.is_(None) |
            ((Job.retrieved_at >= cutoff) & (Job.posted_at.is_(None) | (Job.posted_at >= cutoff))))


class JobRepository:
    """Database operations for the Job model."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def live_upsert(self, listing, now):
        from sqlalchemy.dialects.postgresql import insert

        values = listing.model_dump()
        values["retrieved_at"] = now
        stmt = insert(Job).values(**values)
        return self.session.scalar(stmt.on_conflict_do_update(
            constraint="uq_jobs_source_source_job_id", set_=values
        ).returning(Job.id))

    def create(
        self,
        title: str,
        company: str | None,
        description: str,
        responsibilities: list[str],
        required_skills: list[str],
        preferred_skills: list[str],
        experience_level: str | None,
        location: str | None,
        source: str,
        source_job_id: str | None,
        source_url: str | None,
        **metadata,
    ) -> Job:
        """Create and persist a job posting."""
        job = Job(
            title=title,
            company=company,
            description=description,
            responsibilities=responsibilities,
            required_skills=required_skills,
            preferred_skills=preferred_skills,
            experience_level=experience_level,
            location=location,
            source=source,
            source_job_id=source_job_id,
            source_url=source_url,
            **metadata,
        )

        self.session.add(job)

        try:
            self.session.commit()
        except IntegrityError:
            self.session.rollback()
            raise

        self.session.refresh(job)
        return job

    def get_by_id(self, job_id: int) -> Job | None:
        """Return a job by ID, if one exists."""
        statement = select(Job).where(Job.id == job_id)
        return self.session.scalar(statement)

    def get_by_source_job_id(
        self,
        source: str,
        source_job_id: str,
    ) -> Job | None:
        """Return a job by its source-specific identifier."""
        statement = select(Job).where(
            Job.source == source,
            Job.source_job_id == source_job_id,
        )
        return self.session.scalar(statement)

    def find_candidates(
        self,
        title: str,
        company: str | None,
        location: str | None,
    ) -> list[Job]:
        """Find likely duplicate candidates using database-side filters."""
        statement = select(Job).where(current_listing(), func.lower(Job.title) == title.lower())

        if company is not None:
            statement = statement.where(func.lower(Job.company) == company.lower())

        if location is not None:
            statement = statement.where(func.lower(Job.location) == location.lower())

        return list(self.session.scalars(statement.limit(100)).all())

    def list_jobs(
        self,
        title: str | None = None,
        location: str | None = None,
        experience_level: str | None = None,
        source: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[Job]:
        """Return jobs with optional deterministic filters."""
        statement = select(Job).where(current_listing())

        if title is not None:
            statement = statement.where(
                func.lower(Job.title).contains(title)
            )

        if location is not None:
            statement = statement.where(
                func.lower(Job.location).contains(location)
            )

        if experience_level is not None:
            statement = statement.where(
                func.lower(Job.experience_level) == experience_level
            )

        if source is not None:
            statement = statement.where(
                func.lower(Job.source) == source
            )

        statement = (
            statement
            .order_by(Job.created_at.desc(), Job.id.desc())
            .limit(limit)
            .offset(offset)
        )

        return list(self.session.scalars(statement).all())