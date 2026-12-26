from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import (
    DateTime,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.urls import public_link


class Job(Base):
    """Database model representing a job posting."""

    __tablename__ = "jobs"
    __table_args__ = (
        UniqueConstraint(
            "source",
            "source_job_id",
            name="uq_jobs_source_source_job_id",
        ),
    )

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
        autoincrement=True,
    )

    title: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
        index=True,
    )

    company: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
    )

    description: Mapped[str] = mapped_column(
        String,
        nullable=False,
    )

    responsibilities: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
    )

    required_skills: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
    )

    preferred_skills: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
    )

    experience_level: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    location: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
    )

    source: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        index=True,
    )

    source_job_id: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
        index=True,
    )

    source_url: Mapped[str | None] = mapped_column(
        String(2048),
        nullable=True,
    )

    salary_text: Mapped[str | None]
    work_mode: Mapped[str | None]
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_active: Mapped[bool] = mapped_column(default=True, server_default="true")
    search_query_tag: Mapped[str | None]
    retrieved_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class JobMetadata(BaseModel):
    salary_text: str | None = None
    work_mode: str | None = None
    posted_at: datetime | None = None
    is_active: bool = True
    search_query_tag: str | None = None


class JobCreate(JobMetadata):
    """Request schema for creating a job posting."""

    title: str = Field(max_length=255)
    company: str | None = Field(None, max_length=255)
    description: str = Field(max_length=100_000)
    responsibilities: list[str] = Field(default_factory=list)
    required_skills: list[str] = Field(default_factory=list)
    preferred_skills: list[str] = Field(default_factory=list)
    experience_level: str | None = Field(None, max_length=100)
    location: str | None = Field(None, max_length=255)
    source: str = Field(max_length=100)
    source_job_id: str | None = Field(None, max_length=255)
    source_url: str | None = None

    @field_validator("source_url")
    @classmethod
    def validate_link(cls, value):
        if value and not public_link(value):
            raise ValueError("Invalid job link")
        return value or None


class JobResponse(JobMetadata):
    """Response schema for a job posting."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    company: str | None
    description: str
    responsibilities: list[str]
    required_skills: list[str]
    preferred_skills: list[str]
    experience_level: str | None
    location: str | None
    source: str
    source_job_id: str | None
    source_url: str | None
    retrieved_at: datetime
    created_at: datetime

class JobSearchCache(Base):
    __tablename__ = "job_search_cache"
    query_hash: Mapped[str] = mapped_column(primary_key=True)
    source: Mapped[str]
    location: Mapped[str]
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    job_ids: Mapped[list[int]] = mapped_column(JSONB)
