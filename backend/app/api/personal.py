from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, ConfigDict, StrictBool
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user, require_owned_resume
from app.models.user import User
from app.repositories.personal_repository import export_data
from app.services.llm.router_generator import describe_configured_providers
from app.repositories.resume_repository import StaleVersion
from app.services import document_storage, personal_service, privacy_service, resume_service, usage
from starlette.concurrency import run_in_threadpool


EXPENSIVE = {
    "coding_attempt", "verify_solution", "coding_interview", "create_coding_version",
    "accessible_repositories", "analyze_campaign", "upload_resume", "replace", "read_resume_analysis", "read_resume_text", "read_parsed_resume",
    "read_resume_skills", "create_interview_blueprint", "quick_start_resume_interview",
    "analyze_resume_github_repos", "discover_resume_github_repos", "execute_answer_code",
    "submit_audio_answer", "evaluate_interview_answer", "evaluate_interview_answer_with_llm",
    "request_adaptive_decision", "get_model_answer_comparison", "get_interview_session_report",
    "live_jobs", "job_plan", "suggest_roles", "get_ai_job_explanation", "get_skill_proof",
    "get_ranked_jobs", "get_job_recommendations", "semantic_match_resume_to_job",
    "hybrid_match_resume_to_job", "get_learning_roadmap", "submit", "assess",
}

router = APIRouter(prefix="/me", tags=["Personal data"])


async def consent_context(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not hasattr(request.state, "session_id"):
        yield
        return
    if request.scope["endpoint"].__name__ in EXPENSIVE:
        await run_in_threadpool(usage.rate_limit, user.id, db.bind)
    mixed = any(word in request.url.path for word in ("interview", "github", "roadmap", "coding"))
    token = privacy_service.identity.set((user.id, request.state.session_id, getattr(db, "bind", None), mixed))
    try:
        yield
    finally:
        privacy_service.identity.reset(token)


class Choices(BaseModel):
    model_config = ConfigDict(extra="forbid")
    external_ai: StrictBool
    repository_ai: StrictBool
    audio: StrictBool
    retention_days: Literal[0, 30, 90, 365]


@router.get("/ai-status")
def ai_status():
    return describe_configured_providers()


@router.get("/privacy")
def privacy(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return privacy_service.preferences(db, user.id)


@router.put("/privacy")
def save_choices(body: Choices, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return privacy_service.update(db, user.id, body.model_dump())


@router.get("/export")
def export(response: Response, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    response.headers["Content-Disposition"] = 'attachment; filename="careerlens-data.json"'
    return export_data(db, user)


@router.get("/documents")
def list_documents(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return personal_service.documents(db, user.id)


@router.get("/documents/{resume_id}")
def download(resume_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = require_owned_resume(resume_id, user, db)
    data = document_storage.transfer(row.storage_backend, "read", row.stored_filename)
    return Response(content=data, media_type=row.content_type, headers={
        "Content-Disposition": "attachment; filename*=UTF-8''" + quote(row.original_filename, safe="")})


@router.post("/documents/{resume_id}/versions", status_code=201)
async def replace(resume_id: int, file: UploadFile = File(...),
                  user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_owned_resume(resume_id, user, db)
    try:
        return await resume_service.store_resume(file, user.id, db, replace_id=resume_id)
    except resume_service.UnsupportedResumeTypeError as exc:
        raise HTTPException(400, str(exc)) from exc
    except StaleVersion as exc:
        raise HTTPException(409, "The document changed. Reload before replacing it.") from exc


@router.delete("/documents/{resume_id}", status_code=204)
def delete_document(resume_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    require_owned_resume(resume_id, user, db)
    personal_service.remove(db, user.id, resume_id)
