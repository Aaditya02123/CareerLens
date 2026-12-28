from pydantic import BaseModel, Field

from app.repositories.learning_roadmap_repository import LearningRoadmapRepository
from app.services.job_service import JobService
from app.services.learning_preferences_service import get_learning_preferences
from app.services.learning_resource_service import get_learning_resources_for_user, phase_link
from app.services.learning_effort_service import estimate_learning_effort
from app.services.learning_roadmap_service import build_learning_roadmap, refresh_roadmap_phases
from app.services.skill_gap_service import get_skill_gap
from .discovery import structured


class Practice(BaseModel):
    project: str = Field(min_length=10, max_length=1500)
    questions: list[str] = Field(min_length=1, max_length=5)
    topics: list[str] = Field(default_factory=list, max_length=30)


def plan(db, uid, rid, jid, save=False):
    repo = LearningRoadmapRepository(db)
    existing = repo.get_by_resume_and_job(rid, jid)
    if existing and existing.phases:
        return refresh_roadmap_phases(existing)
    job = JobService(db).get_job(jid)
    gap = get_skill_gap(rid, jid, db)
    items = gap.missing + gap.partial
    skills = [item.skill for item in items]
    data = dict(title=job.title, description=job.description[:2600], responsibilities=job.responsibilities[:5],
                matched=[i.skill for i in gap.matched], missing=[i.skill for i in gap.missing],
                partial=[i.skill for i in gap.partial], ordered_skills=skills,
                preferences=get_learning_preferences(uid, db).model_dump(exclude={"user_id"}))
    try:
        fields = Practice.model_json_schema()["properties"]
        fields["questions"].update(minItems=3, maxItems=3, uniqueItems=True,
                                   items=dict(type="string", minLength=10, maxLength=400))
        fields["topics"].update(minItems=len(skills), maxItems=len(skills),
                                items=dict(type="string", minLength=3, maxLength=240))
        result = structured("Write one mini-project with a measurable deliverable based on the job, "
                            "three interview questions and one concrete study topic per ordered skill in order. "
                            "Do not add skills.", data, fields, operation="roadmap")
        practice = Practice.model_validate(result)
    except Exception as exc:
        raise ValueError("The roadmap generator is unavailable. Retry to generate the project and questions.") from exc
    phases = dict(project=practice.project, questions=practice.questions, blockers=[])
    for index, item in enumerate(items):
        hours = estimate_learning_effort(item.skill, item.status)
        resources = get_learning_resources_for_user(uid, item.skill, db)
        phases["blockers"].append(dict(skill=item.skill, priority=item.priority,
            topic=practice.topics[index] if index < len(practice.topics) else None,
            minimum=hours.minimum_hours, maximum=hours.maximum_hours,
            resources=[phase_link(r) for r in resources]))
    if save:
        build_learning_roadmap(rid, jid, db)
        roadmap = repo.get_by_resume_and_job(rid, jid)
        roadmap.phases = phases
        db.commit()
    return phases
