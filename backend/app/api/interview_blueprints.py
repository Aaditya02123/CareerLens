from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user, require_owned_blueprint, require_owned_resume
from app.models.interview_blueprint import (
    InterviewBlueprint,
    InterviewBlueprintConfig,
    InterviewBlueprintResponse,
)
from app.models.interview_execution import (
    InterviewExecutionSession,
    InterviewExecutionSessionResponse,
)
from app.models.jobs import Job
from app.models.user import User
from app.services.interview_blueprint_service import (
    BlueprintJobDescriptionError,
    BlueprintJobNotFoundError,
    BlueprintResumeAnalysisNotFoundError,
    BlueprintResumeNotFoundError,
    InterviewBlueprintNotFoundError,
    InterviewBlueprintProviderError,
    delete_interview_blueprint,
    generate_interview_blueprint,
    get_interview_blueprint,
    list_interview_blueprints,
)
from app.services.interview_execution_service import (
    InterviewExecutionService,
)
from app.services.llm.ollama_generator import (
    OllamaConfigurationError,
    OllamaProviderError,
)


router = APIRouter(tags=["Interview Blueprints"])


class ResumeInterviewQuickStartRequest(InterviewBlueprintConfig):
    target_role: str = "Full Stack Engineer"
    interview_type: Literal["mixed", "technical", "behavioral", "scenario_based", "problem_solving"] = "mixed"
    difficulty: Literal["easy", "medium", "hard", "adaptive"] = "adaptive"
    duration_minutes: int = Field(default=30, ge=5, le=180)
    question_count: int = Field(default=5, ge=1, le=15)
    job_id: int | None = None


class ResumeInterviewSessionSummary(BaseModel):
    id: int
    blueprint_id: int
    status: str
    target_role: str
    total_questions: int
    answered_questions: int
    created_at: datetime
    started_at: datetime | None
    completed_at: datetime | None


@router.post(
    "/interview-preparation/resumes/{resume_id}/jobs/{job_id}/blueprint",
    response_model=InterviewBlueprintResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_interview_blueprint(
    resume_id: int,
    job_id: int,
    config: InterviewBlueprintConfig | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewBlueprintResponse:
    try:
        require_owned_resume(resume_id, current_user, db)
        return generate_interview_blueprint(
            resume_id=resume_id,
            job_id=job_id,
            session=db,
            config=config,
        )
    except (
        BlueprintResumeNotFoundError,
        BlueprintJobNotFoundError,
        BlueprintResumeAnalysisNotFoundError,
        InterviewBlueprintNotFoundError,
    ) as error:
        raise HTTPException(404, str(error)) from error
    except BlueprintJobDescriptionError as error:
        raise HTTPException(400, str(error)) from error
    except (InterviewBlueprintProviderError, OllamaConfigurationError, OllamaProviderError) as error:
        raise HTTPException(
            503,
            "Interview blueprint generation is temporarily unavailable.",
        ) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            500,
            "The interview blueprint could not be created.",
        ) from error


@router.get(
    "/interview-preparation/blueprints/{blueprint_id}",
    response_model=InterviewBlueprintResponse,
)
def retrieve_interview_blueprint(
    blueprint_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewBlueprintResponse:
    try:
        require_owned_blueprint(blueprint_id, current_user, db)
        return get_interview_blueprint(blueprint_id, db)
    except InterviewBlueprintNotFoundError as error:
        raise HTTPException(404, str(error)) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            500,
            "The interview blueprint could not be retrieved.",
        ) from error


@router.get(
    "/interview-preparation/resumes/{resume_id}/blueprints",
    response_model=list[InterviewBlueprintResponse],
)
def list_resume_interview_blueprints(
    resume_id: int,
    job_id: int | None = Query(default=None),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[InterviewBlueprintResponse]:
    try:
        require_owned_resume(resume_id, current_user, db)
        return list_interview_blueprints(
            resume_id,
            db,
            offset=offset,
            limit=limit,
            job_id=job_id,
        )
    except BlueprintResumeNotFoundError as error:
        raise HTTPException(404, str(error)) from error
    except ValueError as error:
        raise HTTPException(400, str(error)) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            500,
            "The interview blueprints could not be retrieved.",
        ) from error


@router.delete(
    "/interview-preparation/blueprints/{blueprint_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def remove_interview_blueprint(
    blueprint_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    try:
        require_owned_blueprint(blueprint_id, current_user, db)
        delete_interview_blueprint(blueprint_id, db)
    except InterviewBlueprintNotFoundError as error:
        raise HTTPException(404, str(error)) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            500,
            "The interview blueprint could not be deleted.",
        ) from error


@router.post(
    "/interview-preparation/resumes/{resume_id}/quick-start",
    response_model=InterviewExecutionSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
def quick_start_resume_interview(
    resume_id: int,
    request: ResumeInterviewQuickStartRequest | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewExecutionSessionResponse:
    """Generate a resume-grounded blueprint and start an execution session in one action."""
    require_owned_resume(resume_id, current_user, db)
    req = request or ResumeInterviewQuickStartRequest()

    # Resolve job context
    job = None
    if req.job_id is not None:
        job = db.get(Job, req.job_id)
        if job is None:
            raise HTTPException(404, "The specified job was not found.")
    else:
        # Match by title or fallback to first job
        job = db.query(Job).filter(Job.title.ilike(f"%{req.target_role}%")).first()
        if job is None:
            job = db.query(Job).first()

    if job is None:
        # Create baseline target role job
        job = Job(
            title=req.target_role,
            company="CareerLens Verified Track",
            description=f"Core technical competencies and architectural expectations for {req.target_role}.",
            responsibilities=[f"Deliver robust engineering solutions for {req.target_role}"],
            required_skills=["Python", "FastAPI", "React", "Problem Solving"],
            preferred_skills=["System Design", "Cloud Architecture"],
        )
        db.add(job)
        db.commit()
        db.refresh(job)

    # Generate grounded blueprint
    config = InterviewBlueprintConfig(
        interview_type=req.interview_type,
        difficulty=req.difficulty,
        duration_minutes=req.duration_minutes,
        question_count=req.question_count,
        github_repo_urls=req.github_repo_urls,
        github_username=req.github_username,
        github_token=req.github_token,
        fit_threshold_strong=req.fit_threshold_strong,
        fit_threshold_neutral=req.fit_threshold_neutral,
    )
    try:
        blueprint_resp = generate_interview_blueprint(
            resume_id=resume_id,
            job_id=job.id,
            session=db,
            config=config,
        )
    except (
        BlueprintResumeNotFoundError,
        BlueprintJobNotFoundError,
        BlueprintResumeAnalysisNotFoundError,
    ) as error:
        raise HTTPException(404, str(error)) from error
    except BlueprintJobDescriptionError as error:
        raise HTTPException(400, str(error)) from error
    except (InterviewBlueprintProviderError, OllamaConfigurationError, OllamaProviderError) as error:
        raise HTTPException(503, "AI question generation failed. Check Ollama and retry.") from error
    except Exception as error:
        raise HTTPException(
            500,
            "Failed to generate interview blueprint.",
        ) from error

    # Create execution session and start it
    exec_service = InterviewExecutionService(db)
    session_resp = exec_service.create_session(blueprint_resp.id)
    started_session = exec_service.start_session(session_resp.id)
    return started_session


@router.get(
    "/interview-preparation/resumes/{resume_id}/sessions",
    response_model=list[ResumeInterviewSessionSummary],
)
def list_resume_interview_sessions(
    resume_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ResumeInterviewSessionSummary]:
    """List previous interview sessions grounded on this resume."""
    require_owned_resume(resume_id, current_user, db)

    statement = (
        select(InterviewExecutionSession, InterviewBlueprint.target_role)
        .join(InterviewBlueprint, InterviewExecutionSession.blueprint_id == InterviewBlueprint.id)
        .where(InterviewBlueprint.resume_id == resume_id)
        .order_by(InterviewExecutionSession.created_at.desc())
    )
    rows = db.execute(statement).all()

    return [
        ResumeInterviewSessionSummary(
            id=sess.id,
            blueprint_id=sess.blueprint_id,
            status=sess.status.value if hasattr(sess.status, "value") else str(sess.status),
            target_role=target_role,
            total_questions=sess.total_questions,
            answered_questions=sess.answered_questions,
            created_at=sess.created_at,
            started_at=sess.started_at,
            completed_at=sess.completed_at,
        )
        for sess, target_role in rows
    ]
