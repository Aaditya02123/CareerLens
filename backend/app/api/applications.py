from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.repositories.application_repository import ConcurrentStatusChange
from app.core.security import get_current_user, require_current_user_id
from app.models.application import (
    ApplicationCreate,
    ApplicationResponse,
    ApplicationStatusUpdate,
)
from app.models.user import User
from app.services.application_service import (
    ApplicationNotFoundError,
    ApplicationService,
    DuplicateApplicationError,
    JobNotFoundError,
    UserNotFoundError,
)

router = APIRouter()


@router.post(
    "/applications",
    response_model=ApplicationResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_application(
    application_data: ApplicationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ApplicationResponse:
    """Create a tracked job application."""
    require_current_user_id(application_data.user_id, current_user)
    service = ApplicationService(db)

    try:
        application = service.create_application(application_data)
    except (UserNotFoundError, JobNotFoundError) as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(error),
        ) from error
    except DuplicateApplicationError as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(error),
        ) from error
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid application status or transition.",
        ) from error
    except IntegrityError as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This application already exists.",
        ) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="The application could not be created.",
        ) from error

    return ApplicationResponse.model_validate(application)


@router.get(
    "/applications/{application_id}",
    response_model=ApplicationResponse,
)
def get_application(
    application_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ApplicationResponse:
    """Retrieve a tracked application."""
    service = ApplicationService(db)

    try:
        application = service.get_application(application_id)
        require_current_user_id(application.user_id, current_user)
    except ApplicationNotFoundError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(error),
        ) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="The application could not be retrieved.",
        ) from error

    return ApplicationResponse.model_validate(application)


@router.get(
    "/users/{user_id}/applications",
    response_model=list[ApplicationResponse],
)
def list_user_applications(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ApplicationResponse]:
    """List all applications tracked by a user."""
    require_current_user_id(user_id, current_user)
    service = ApplicationService(db)

    try:
        applications = service.list_applications_for_user(user_id)
    except UserNotFoundError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(error),
        ) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="The applications could not be retrieved.",
        ) from error

    return [
        ApplicationResponse.model_validate(application)
        for application in applications
    ]


@router.delete("/applications/{application_id}")
def remove_application(application_id: int, db: Session = Depends(get_db),
                       current_user: User = Depends(get_current_user)):
    service = ApplicationService(db)
    try:
        require_current_user_id(service.get_application(application_id).user_id, current_user)
    except ApplicationNotFoundError:
        raise HTTPException(404, "Application unavailable.") from None
    if not service.remove(current_user.id, application_id):
        raise HTTPException(404, "Application unavailable.")
    return {"removed": True}


@router.patch(
    "/applications/{application_id}/status",
    response_model=ApplicationResponse,
)
def update_application_status(
    application_id: int,
    status_data: ApplicationStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ApplicationResponse:
    """Update the status of a tracked application."""
    service = ApplicationService(db)

    try:
        existing = service.get_application(application_id)
        require_current_user_id(existing.user_id, current_user)
        application = service.update_application_status(
            application_id=application_id,
            new_status=status_data.status,
        )
    except ConcurrentStatusChange as error:
        raise HTTPException(409, "Application status changed. Refresh and retry.") from error
    except ApplicationNotFoundError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(error),
        ) from error
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid application status or transition.",
        ) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="The application status could not be updated.",
        ) from error

    return ApplicationResponse.model_validate(application)
