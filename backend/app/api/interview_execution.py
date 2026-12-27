from fastapi import Form, UploadFile, APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user, require_owned_blueprint, require_owned_execution_session
from app.models.interview_execution import (
    CodeRunRequest, CodeRunResponse,
    InterviewExecutionSessionResponse,
    InterviewSessionAnswerCreate,
)
from app.models.user import User
from app.services.code_execution_service import run_code
from app.services.interview_speech_service import submit_audio
from app.services.privacy_service import permitted
from app.services.interview_provider import ProviderUnavailable
from app.services.interview_execution_service import (
    EmptyInterviewBlueprintError,
    InterviewExecutionAnswerError,
    InterviewExecutionBlueprintNotFoundError,
    InterviewExecutionSessionNotFoundError,
    InterviewExecutionService,
    InvalidInterviewExecutionTransitionError,
)


router = APIRouter(tags=["Interview Sessions"])


@router.post(
    "/interview-preparation/blueprints/{blueprint_id}/sessions",
    response_model=InterviewExecutionSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_interview_execution_session(
    blueprint_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewExecutionSessionResponse:
    try:
        require_owned_blueprint(blueprint_id, current_user, db)
        return InterviewExecutionService(db).create_session(blueprint_id)
    except InterviewExecutionBlueprintNotFoundError as error:
        raise HTTPException(404, str(error)) from error
    except EmptyInterviewBlueprintError as error:
        raise HTTPException(422, str(error)) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            500,
            "The interview session could not be created.",
        ) from error


@router.get(
    "/interview-preparation/sessions/{session_id}",
    response_model=InterviewExecutionSessionResponse,
)
def get_interview_execution_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewExecutionSessionResponse:
    try:
        require_owned_execution_session(session_id, current_user, db)
        return InterviewExecutionService(db).get_session(session_id)
    except InterviewExecutionSessionNotFoundError as error:
        raise HTTPException(404, str(error)) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            500,
            "The interview session could not be retrieved.",
        ) from error


@router.post(
    "/interview-preparation/sessions/{session_id}/start",
    response_model=InterviewExecutionSessionResponse,
)
def start_interview_execution_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewExecutionSessionResponse:
    try:
        require_owned_execution_session(session_id, current_user, db)
        return InterviewExecutionService(db).start_session(session_id)
    except InterviewExecutionSessionNotFoundError as error:
        raise HTTPException(404, str(error)) from error
    except InvalidInterviewExecutionTransitionError as error:
        raise HTTPException(409, str(error)) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            500,
            "The interview session could not be started.",
        ) from error


@router.post(
    "/interview-preparation/sessions/{session_id}/answers",
    response_model=InterviewExecutionSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
def submit_interview_execution_answer(
    session_id: int,
    answer_data: InterviewSessionAnswerCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> InterviewExecutionSessionResponse:
    try:
        require_owned_execution_session(session_id, current_user, db)
        return InterviewExecutionService(db).submit_answer(
            session_id=session_id,
            answer_data=answer_data,
        )
    except InterviewExecutionSessionNotFoundError as error:
        raise HTTPException(404, str(error)) from error
    except (
        InterviewExecutionAnswerError,
        InvalidInterviewExecutionTransitionError,
    ) as error:
        raise HTTPException(422, str(error)) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            500,
            "The interview answer could not be submitted.",
        ) from error


@router.post("/interview-preparation/sessions/{session_id}/answers/{answer_id}/run-code",
             response_model=CodeRunResponse, status_code=201)
def execute_answer_code(session_id: int, answer_id: int, body: CodeRunRequest,
                        db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    session = require_owned_execution_session(session_id, current_user, db)
    try:
        return run_code(db, session, answer_id, body)
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(409, "Code cannot be run for this answer. Check test configuration and evaluation status.") from exc
    except ProviderUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc


@router.post("/interview-preparation/sessions/{session_id}/answers/audio",
             response_model=InterviewExecutionSessionResponse, status_code=201)
def submit_audio_answer(session_id: int, audio: UploadFile, question_id: int = Form(gt=0),
                        notes: str = Form("", max_length=32000), db: Session = Depends(get_db),
                        current_user: User = Depends(get_current_user)):
    require_owned_execution_session(session_id, current_user, db)
    if not permitted(db, current_user.id, "audio"):
        raise HTTPException(403, "Enable transcription in account privacy settings first.")
    try:
        return submit_audio(db, session_id, question_id, audio, notes)
    except ProviderUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except (InterviewExecutionAnswerError, InvalidInterviewExecutionTransitionError) as exc:
        raise HTTPException(422, str(exc)) from exc
