from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field
from sqlalchemy import Boolean, DateTime, ForeignKey, JSON, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base

ComplexityVerdict = Literal[
    "verified_depth",
    "moderate_evidence",
    "surface_or_template",
    "unverified_claims",
]


class GitHubCodeSnippet(BaseModel):
    repo: str
    file_path: str
    start_line: int = Field(ge=1)
    end_line: int = Field(ge=1)
    language: str = "text"
    code: str
    symbol: str = ""
    commit_sha: str = ""
    structural: bool = False
    focus_hint: str = ""


class GitHubAuthenticitySignals(BaseModel):
    repo_full_name: str
    commit_sha: str
    analyzed_commit_count: int = Field(ge=0, default=0)
    is_fork: bool = False
    single_bulk_dump_suspected: bool = False
    incremental_development: bool = False
    has_tests: bool = False
    has_error_handling: bool = False
    has_docker_or_ci: bool = False
    detected_frameworks: list[str] = Field(default_factory=list)
    verified_resume_skills: list[str] = Field(default_factory=list)
    unverified_resume_skills: list[str] = Field(default_factory=list)
    complexity_verdict: ComplexityVerdict = "moderate_evidence"
    authenticity_flags: list[str] = Field(default_factory=list)


class GitHubRepoDossierPayload(BaseModel):
    repo_full_name: str
    repo_url: str
    default_branch: str = "main"
    commit_sha: str
    evidence_index: dict[str, Any] = Field(default_factory=dict)
    private: bool = False
    primary_language: str | None = None
    detected_frameworks: list[str] = Field(default_factory=list)
    key_files: list[str] = Field(default_factory=list)
    architectural_summary: str = ""
    code_snippets: list[GitHubCodeSnippet] = Field(default_factory=list)
    missing_engineering_practices: list[str] = Field(default_factory=list)
    authenticity_signals: GitHubAuthenticitySignals
    readme_excerpt_isolated: str | None = None
    cached: bool = False


class GitHubAnalyzeRequest(BaseModel):
    repo_urls: list[str] = Field(default_factory=list, max_length=5)
    github_username: str | None = Field(None, max_length=40)
    github_token: str | None = Field(default=None, max_length=512, pattern=r"^[!-~]+$", repr=False, exclude=True)


class GitHubAnalyzeResponse(BaseModel):
    resume_id: int
    dossiers: list[GitHubRepoDossierPayload] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class GitHubRepoSummary(BaseModel):
    full_name: str
    html_url: str
    description: str | None = None
    language: str | None = None
    stargazers_count: int = 0
    fork: bool = False
    private: bool = False
    source: Literal["resume", "github_profile"] = "resume"


class GitHubDiscoveryResponse(BaseModel):
    resume_id: int
    discovered_repos: list[GitHubRepoSummary] = Field(default_factory=list)
    oauth_configured: bool = False


class GitHubRepoDossier(Base):
    """Persisted commit-SHA-keyed static dossier (never stores tokens or raw secrets)."""

    __tablename__ = "github_repo_dossiers"
    __table_args__ = (
        UniqueConstraint("resume_id", "repo_full_name", "commit_sha", name="uq_dossier_resume_repo_commit"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    resume_id: Mapped[int | None] = mapped_column(
        ForeignKey("resumes.id"), nullable=True, index=True
    )
    repo_full_name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    repo_url: Mapped[str] = mapped_column(String(512), nullable=False)
    commit_sha: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    default_branch: Mapped[str] = mapped_column(String(100), nullable=False, default="main")
    is_fork: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_private: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    dossier_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
