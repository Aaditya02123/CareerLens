from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.services.usage import Limited
from app.core.database import get_db
from app.core.security import get_current_user, require_owned_resume
from app.models.job_explanation import AIJobExplanationResponse
from app.models.match_explaination import MatchExplanationResponse
from app.models.user import User
from app.services.hybrid_matching_service import (
    JobNotFoundError,
    ResumeAnalysisNotFoundError,
)
from app.services.job_explanation_service import (
    generate_job_explanation,
)
from app.services.match_explaination_service import explain_match
from app.services.skill_proof_service import skill_proof
from app.services.llm.errors import AIProviderError


router = APIRouter()


@router.get(
    "/matching/resumes/{resume_id}/jobs/{job_id}/explanation",
    response_model=MatchExplanationResponse,
)
def get_match_explanation(
    resume_id: int,
    job_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MatchExplanationResponse:
    try:
        require_owned_resume(resume_id, current_user, db)
        return explain_match(
            resume_id=resume_id,
            job_id=job_id,
            session=db,
        )
    except HTTPException:
        raise
    except ResumeAnalysisNotFoundError as error:
        raise HTTPException(
            status_code=404,
            detail=str(error),
        ) from error
    except JobNotFoundError as error:
        raise HTTPException(
            status_code=404,
            detail=str(error),
        ) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            status_code=500,
            detail="The match explanation could not be calculated.",
        ) from error


@router.get(
    "/matching/resumes/{resume_id}/jobs/{job_id}/ai-explanation",
    response_model=AIJobExplanationResponse,
)
def get_ai_job_explanation(
    resume_id: int,
    job_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AIJobExplanationResponse:
    try:
        require_owned_resume(resume_id, current_user, db)
        result = generate_job_explanation(
            resume_id=resume_id,
            job_id=job_id,
            session=db,
        )

        return AIJobExplanationResponse(
            **result.model_dump()
        )

    except HTTPException:
        raise
    except ResumeAnalysisNotFoundError as error:
        raise HTTPException(
            status_code=404,
            detail=str(error),
        ) from error
    except JobNotFoundError as error:
        raise HTTPException(
            status_code=404,
            detail=str(error),
        ) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            status_code=500,
            detail="The AI job explanation could not be generated.",
        ) from error
    except Limited:
        raise
    except Exception as error:
        raise HTTPException(
            status_code=503,
            detail="The AI explanation service is currently unavailable.",
        ) from error


@router.get("/matching/resumes/{resume_id}/jobs/{job_id}/skill-proof")
def get_skill_proof(resume_id: int, job_id: int, db: Session = Depends(get_db),
                    current_user: User = Depends(get_current_user)) -> dict[str, str]:
    require_owned_resume(resume_id, current_user, db)
    try:
        return skill_proof(db, resume_id, job_id)
    except (ResumeAnalysisNotFoundError, JobNotFoundError) as error:
        raise HTTPException(404, str(error)) from error
    except (AIProviderError, ValueError) as error:
        raise HTTPException(503, "Skill summaries are temporarily unavailable.") from error
