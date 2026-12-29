from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.user import User

from app.models.profile import CareerProfile
from app.services.profile_service import get_profile

from app.services import evidence

router = APIRouter()


@router.get("/profile/evidence")
def evidence_profile(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return evidence.profile(db, user.id)


@router.patch("/profile/evidence")
def update_evidence(data: evidence.Review, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return evidence.save(db, user.id, data)


@router.get("/profile", response_model=CareerProfile)
def read_profile(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> CareerProfile:
    """Return the current career profile."""
    return get_profile(user, db)