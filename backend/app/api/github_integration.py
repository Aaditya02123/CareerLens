from __future__ import annotations

from pydantic import BaseModel, Field

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.services.usage import Limited
from app.core.database import get_db
from app.core.security import get_current_user, require_owned_resume
from app.models.github_dossier import (
    GitHubAnalyzeRequest,
    GitHubAnalyzeResponse,
    GitHubDiscoveryResponse,
    GitHubRepoSummary,
)
from app.models.resume import StructuredResume
from app.models.skills import CategorizedSkillResult
from app.models.user import User
from app.repositories.resume_analysis_repository import ResumeAnalysisRepository
from app.services import github_oauth
from app.services.github_repo_service import (
    GitHubRepoError,
    GitHubRepoService,
    extract_github_repos_from_text,
    parse_github_repo_identifier,
)

router = APIRouter(tags=["GitHub Integration"])


@router.get("/github/oauth/status")
def github_oauth_status() -> dict:
    return github_oauth.status()


@router.get("/github/oauth/authorize-url")
def github_oauth_authorize_url(redirect_uri: str = Query(..., max_length=512),
                               current_user: User = Depends(get_current_user)):
    return github_oauth.authorize(current_user.id, redirect_uri)


class Callback(BaseModel):
    code: str = Field(min_length=1, max_length=512, repr=False)
    state: str = Field(min_length=32, max_length=128)


@router.post("/github/oauth/callback")
def complete_oauth(payload: Callback, current_user: User = Depends(get_current_user)):
    return github_oauth.exchange(current_user.id, payload.state, payload.code)


class RepositoryPage(BaseModel):
    connection: str = Field(min_length=1, max_length=512, repr=False, pattern=r"^[!-~]+$")
    page: int = Field(ge=1,le=100,default=1)


@router.post("/github/repositories", response_model=list[GitHubRepoSummary])
def accessible_repositories(payload: RepositoryPage, current_user: User = Depends(get_current_user),
                            db: Session = Depends(get_db)):
    token = github_oauth.resolve(current_user.id, payload.connection)
    try:
        return GitHubRepoService(db).accessible(token, payload.page)
    except GitHubRepoError as error:
        raise HTTPException(400, str(error)) from None


class Connection(BaseModel):
    connection: str = Field(pattern=r"^oauth:[a-zA-Z0-9_-]{43}$", repr=False)


@router.post("/github/oauth/disconnect", status_code=204)
def disconnect_oauth(payload: Connection, current_user: User = Depends(get_current_user)) -> None:
    github_oauth.disconnect(current_user.id, payload.connection)


@router.get(
    "/interview-preparation/resumes/{resume_id}/github/discover",
    response_model=GitHubDiscoveryResponse,
)
def discover_resume_github_repos(
    resume_id: int,
    github_username: str | None = Query(default=None, max_length=40),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> GitHubDiscoveryResponse:
    """Auto-discover GitHub repos linked in the resume and optionally from a GitHub username."""
    require_owned_resume(resume_id, current_user, db)
    analysis = ResumeAnalysisRepository(db).get_by_resume_id(resume_id)

    discovered: list[GitHubRepoSummary] = []
    seen: set[str] = set()

    if analysis is not None and analysis.structured_resume:
        raw_blob = str(analysis.structured_resume)
        for repo_ref in extract_github_repos_from_text(raw_blob):
            try:
                owner, repo = parse_github_repo_identifier(repo_ref)
            except GitHubRepoError:
                continue
            full_name = f"{owner}/{repo}"
            if full_name.lower() not in seen:
                seen.add(full_name.lower())
                discovered.append(
                    GitHubRepoSummary(
                        full_name=full_name,
                        html_url=f"https://github.com/{full_name}",
                        description="Linked directly in uploaded resume",
                        source="resume",
                    )
                )

    if github_username and github_username.strip():
        service = GitHubRepoService(db)
        try:
            profile_repos = service.list_public_repos_for_username(github_username.strip())
            for item in profile_repos:
                if item.full_name.lower() not in seen:
                    seen.add(item.full_name.lower())
                    discovered.append(item)
        except GitHubRepoError as error:
            raise HTTPException(400, str(error)) from error

    return GitHubDiscoveryResponse(
        resume_id=resume_id,
        discovered_repos=discovered,
        oauth_configured=github_oauth.status()["oauth_configured"],
    )


@router.post(
    "/interview-preparation/resumes/{resume_id}/github/analyze",
    response_model=GitHubAnalyzeResponse,
)
def analyze_resume_github_repos(
    resume_id: int,
    payload: GitHubAnalyzeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> GitHubAnalyzeResponse:
    """Run static read-only GitHub inspection with secret redaction and authenticity verification."""
    try:
        require_owned_resume(resume_id, current_user, db)
        analysis = ResumeAnalysisRepository(db).get_by_resume_id(resume_id)

        structured_resume = (
            StructuredResume.model_validate(analysis.structured_resume)
            if analysis is not None and analysis.structured_resume
            else None
        )
        categorized_skills = (
            CategorizedSkillResult.model_validate(analysis.categorized_skills)
            if analysis is not None and analysis.categorized_skills
            else None
        )

        service = GitHubRepoService(db)
        token = github_oauth.resolve(current_user.id, payload.github_token)
        target_refs = list(payload.repo_urls)

        if not target_refs:
            raise HTTPException(422, "Choose at least one repository to inspect.")

        dossiers = []
        warnings: list[str] = []
        for ref in target_refs[:5]:
            try:
                dossier = service.inspect_repository(
                    ref,
                    resume_id=resume_id,
                    structured_resume=structured_resume,
                    categorized_skills=categorized_skills,
                    github_token=token,
                )
                dossiers.append(dossier)
            except GitHubRepoError as error:
                warnings.append(str(error))

        return GitHubAnalyzeResponse(
            resume_id=resume_id,
            dossiers=dossiers,
            warnings=warnings,
        )
    except (HTTPException, github_oauth.OAuthError):
        raise
    except SQLAlchemyError as error:
        raise HTTPException(500, "Failed to persist or read GitHub repository analysis.") from error
    except Limited:
        raise
    except Exception as error:
        raise HTTPException(500, "GitHub repository inspection failed.") from error
