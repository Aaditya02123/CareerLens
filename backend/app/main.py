import os

from fastapi import Depends, FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# Import the database initialization module so that all SQLAlchemy models
# are registered before the application handles any ORM queries.
import app.core.init_db  # noqa: F401

from app.api.applications import router as applications_router
from app.api.auth import router as auth_router
from app.api.github_integration import router as github_integration_router
from app.api.health import router as health_router
from app.api.campus import router as campus_router
from app.api.placement import router as placement_router
from app.api.coding import router as coding_router
from app.api.organizations import router as organizations_router
from app.api.hybrid_matching import router as hybrid_matching_router
from app.api.interview_evaluation import (
    router as interview_evaluation_router,
)
from app.api.interview_blueprints import (
    router as interview_blueprints_router,
)
from app.api.interview_execution import (
    router as interview_execution_router,
)
from app.api.interview_proctoring import (
    router as interview_proctoring_router,
)
from app.api.adaptive_interview import (
    router as adaptive_interview_router,
)
from app.api.interview_evaluation_scorecard import (
    router as interview_evaluation_scorecard_router,
)
from app.api.interview_preparation import (
    router as interview_preparation_router,
)
from app.api.interview_report import (
    router as interview_report_router,
)
from app.api.interview_sessions import (
    router as interview_sessions_router,
)
from app.api.job_ranking import router as job_ranking_router
from app.api.job_recommendation import (
    router as job_recommendation_router,
)
from app.api.jobs import router as jobs_router
from app.api.learning_preferences import (
    router as learning_preferences_router,
)
from app.api.learning_resources import (
    router as learning_resources_router,
)
from app.api.learning_roadmap import router as learning_roadmap_router
from app.api.learning_schedule import router as learning_schedule_router
from app.api.match_explaination import (
    router as match_explanation_router,
)
from app.api.matching import router as matching_router
from app.api.profile import router as profile_router
from app.api.resume import router as resume_router
from app.api.semantic_matching import (
    router as semantic_matching_router,
)
from app.api.skill_gap import router as skill_gap_router
from app.api.users import router as users_router
from app.core.http import RequestLimits, internal_error, invalid_request
from app.services.github_oauth import OAuthError
from app.services.auth_service import AuthError
from app.services.llm.errors import AIConfigurationError, AIProviderError
from app.services.document_storage import MissingDocument, StorageError
from app.api.usage import router as usage_router
from app.api.tasks import router as tasks_router
from app.api.personal import router as personal_router, consent_context
from app.services.personal_service import maintenance_lifespan

from app.services.usage import validate_settings
from app.core import monitoring, runtime

runtime.validate()
validate_settings()
monitoring.configure()
app = FastAPI(title="CareerLens API", lifespan=maintenance_lifespan)
app.add_middleware(monitoring.RequestLog)
app.add_middleware(RequestLimits)
app.add_exception_handler(RequestValidationError, invalid_request)
app.add_exception_handler(Exception, internal_error)


@app.exception_handler(AIConfigurationError)
@app.exception_handler(AIProviderError)
async def ai_failure(request, exc):
    return JSONResponse({"detail": "AI is unavailable. Check Files & privacy or retry later."}, 503)


@app.exception_handler(StorageError)
async def storage_failure(request, exc):
    if isinstance(exc, MissingDocument):
        return JSONResponse({"detail": "The original file is missing. Upload a replacement."}, 404)
    return JSONResponse({"detail": "Private document storage unavailable. Please retry."}, 503)


@app.exception_handler(AuthError)
async def auth_failure(request, exc):
    headers = {"Retry-After": str(exc.retry)} if exc.retry else {}
    return JSONResponse({"detail": exc.message}, exc.status, headers=headers)


@app.exception_handler(OAuthError)
async def oauth_failure(request, exc):
    return JSONResponse({"detail": str(exc)}, 400)


_cors_origins_env = os.getenv("CORS_ALLOW_ORIGINS", "")
_allowed_origins = (
    [origin.strip() for origin in _cors_origins_env.split(",") if origin.strip()]
    if _cors_origins_env.strip()
    else [
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    ]
)

if "*" in _allowed_origins:
    raise RuntimeError("Credentialed requests require explicit trusted origins.")
app.state.trusted_origins = set(_allowed_origins)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


app.include_router(health_router)
app.include_router(auth_router)
_authenticated = [Depends(consent_context)]
app.include_router(usage_router, dependencies=_authenticated)
app.include_router(coding_router, dependencies=_authenticated)
app.include_router(organizations_router, dependencies=_authenticated)
app.include_router(placement_router, dependencies=_authenticated)
app.include_router(campus_router, dependencies=_authenticated)
app.include_router(tasks_router, dependencies=_authenticated)
app.include_router(personal_router, dependencies=_authenticated)
app.include_router(profile_router, dependencies=_authenticated)
app.include_router(resume_router, dependencies=_authenticated)
app.include_router(users_router, dependencies=_authenticated)
app.include_router(jobs_router, dependencies=_authenticated)
app.include_router(learning_preferences_router, dependencies=_authenticated)
app.include_router(matching_router, dependencies=_authenticated)
app.include_router(semantic_matching_router, dependencies=_authenticated)
app.include_router(hybrid_matching_router, dependencies=_authenticated)
app.include_router(job_ranking_router, dependencies=_authenticated)
app.include_router(match_explanation_router, dependencies=_authenticated)
app.include_router(job_recommendation_router, dependencies=_authenticated)
app.include_router(learning_roadmap_router, dependencies=_authenticated)
app.include_router(learning_schedule_router, dependencies=_authenticated)
app.include_router(skill_gap_router, dependencies=_authenticated)
app.include_router(learning_resources_router, dependencies=_authenticated)
app.include_router(applications_router, dependencies=_authenticated)
app.include_router(interview_preparation_router, dependencies=_authenticated)
app.include_router(interview_sessions_router, dependencies=_authenticated)
app.include_router(interview_evaluation_router, dependencies=_authenticated)
app.include_router(interview_report_router, dependencies=_authenticated)
app.include_router(interview_blueprints_router, dependencies=_authenticated)
app.include_router(interview_execution_router, dependencies=_authenticated)
app.include_router(adaptive_interview_router, dependencies=_authenticated)
app.include_router(interview_evaluation_scorecard_router, dependencies=_authenticated)
app.include_router(interview_proctoring_router, dependencies=_authenticated)
app.include_router(github_integration_router, dependencies=_authenticated)
