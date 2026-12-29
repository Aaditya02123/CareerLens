from sqlalchemy.orm import Session

from app.models.jobs import Job
from app.models.profile import CareerProfile
from app.models.user import User
from app.repositories.resume_analysis_repository import ResumeAnalysisRepository


def get_profile(user: User, db: Session) -> CareerProfile:
    analysis = ResumeAnalysisRepository(db).latest_for_user(user.id)
    skills = analysis.categorized_skills.get("skills", []) if analysis else []
    names = [item["name"] for item in skills if isinstance(item, dict) and item.get("name")]
    review = getattr(analysis, "review", None) or {}
    target = db.get(Job, review["target"]) if review.get("target") else None
    return CareerProfile(name=user.name, target_role=target.title if target else "", skills=list(dict.fromkeys(names)))
