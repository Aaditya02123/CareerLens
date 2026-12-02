from __future__ import annotations

import os
import secrets
from urllib import parse

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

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
from app.services.github_repo_service import (
    GitHubRepoError,
    GitHubRepoService,
    extract_github_repos_from_text,
    parse_github_repo_identifier,
)

router = APIRouter(tags=["GitHub Integration"])


@router.get("/github/oauth/status")
def github_oauth_status() -> dict:
    """Report whether optional GitHub OAuth is configured for private repos."""
    return GitHubRepoService.oauth_status()


@router.get("/github/oauth/authorize-url")
def github_oauth_authorize_url(
    redirect_uri: str = Query(..., min_length=8),
) -> dict[str, str]:
    """Build a read-only GitHub OAuth authorization URL when client credentials exist."""
    client_id = os.getenv("GITHUB_CLIENT_ID", "").strip()
    if not client_id:
        raise HTTPException(
            501,
            "GitHub OAuth is not configured on this server. Public URLs and transient read-only tokens remain supported.",
        )
    state = secrets.token_urlsafe(16)
    query = parse.urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": "read:user repo",
            "state": state,
        }
    )
    return {
        "authorize_url": f"https://github.com/login/oauth/authorize?{query}",
        "state": state,
    }


@router.get(
    "/interview-preparation/resumes/{resume_id}/github/discover",
    response_model=GitHubDiscoveryResponse,
)
def discover_resume_github_repos(
    resume_id: int,
    github_username: str | None = Query(default=None),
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
            owner, repo = parse_github_repo_identifier(repo_ref)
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
        oauth_configured=GitHubRepoService.oauth_status()["oauth_configured"],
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
        target_refs = list(payload.repo_urls)

        if not target_refs and payload.github_username:
            try:
                top_repos = service.list_public_repos_for_username(
                    payload.github_username,
                    github_token=payload.github_token,
                    limit=3,
                )
                target_refs = [repo.html_url for repo in top_repos]
            except GitHubRepoError as error:
                raise HTTPException(400, str(error)) from error

        if not target_refs and analysis is not None and analysis.structured_resume:
            target_refs = extract_github_repos_from_text(str(analysis.structured_resume))[:3]

        dossiers = []
        warnings: list[str] = []
        for ref in target_refs[:5]:
            try:
                dossier = service.inspect_repository(
                    ref,
                    resume_id=resume_id,
                    structured_resume=structured_resume,
                    categorized_skills=categorized_skills,
                    github_token=payload.github_token,
                )
                dossiers.append(dossier)
            except GitHubRepoError as error:
                warnings.append(f"{ref}: {error}")

        return GitHubAnalyzeResponse(
            resume_id=resume_id,
            dossiers=dossiers,
            warnings=warnings,
        )
    except HTTPException:
        raise
    except SQLAlchemyError as error:
        raise HTTPException(500, "Failed to persist or read GitHub repository analysis.") from error
    except Exception as error:
        raise HTTPException(500, f"GitHub repository inspection failed: {error}") from error
