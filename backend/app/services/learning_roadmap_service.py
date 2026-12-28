from sqlalchemy.orm import Session

from app.models.learning_roadmap import (
    JobLearningRoadmapResponse,
)
from app.repositories.learning_roadmap_repository import (
    LearningRoadmapRepository,
)
from app.services.learning_effort_service import (
    estimate_learning_effort,
)
from app.services.learning_resource_service import refresh_phase_links
from app.services.skill_gap_service import get_skill_gap


def refresh_roadmap_phases(roadmap):
    """Recalculate saved phase hours without changing progress or regenerating content."""
    phases = refresh_phase_links(getattr(roadmap, "phases", None))
    if not phases:
        return phases
    statuses = {item.skill.casefold(): item.skill_gap_status for item in roadmap.items}
    for blocker in phases["blockers"]:
        status = statuses.get(blocker["skill"].casefold())
        if status is None:
            continue
        effort = estimate_learning_effort(blocker["skill"], status)
        if effort.available:
            blocker.update(minimum=effort.minimum_hours, maximum=effort.maximum_hours)
    return phases


def _response_from_persisted_roadmap(
    roadmap,
) -> JobLearningRoadmapResponse:
    """Convert persisted roadmap items to the API response."""
    response_items = []

    for item in roadmap.items:
        effort = estimate_learning_effort(
            skill=item.skill,
            gap_status=item.skill_gap_status,
            reason=item.reason,
        )

        response_items.append(
            {
                "id": item.id,
                "skill": item.skill,
                "status": item.skill_gap_status,
                "priority": item.priority,
                "reason": item.reason,
                "progress_status": item.progress_status,
                "minimum_hours": effort.minimum_hours,
                "maximum_hours": effort.maximum_hours,
                "effort_available": effort.available,
            }
        )

    available_efforts = [
        item
        for item in response_items
        if item["effort_available"]
    ]

    total_minimum_hours = sum(
        item["minimum_hours"]
        for item in available_efforts
    )
    total_maximum_hours = sum(
        item["maximum_hours"]
        for item in available_efforts
    )

    effort_available_items = len(available_efforts)
    effort_unavailable_items = (
        len(response_items) - effort_available_items
    )

    return JobLearningRoadmapResponse(
        resume_id=roadmap.resume_id,
        job_id=roadmap.job_id,
        total_items=len(response_items),
        total_minimum_hours=total_minimum_hours,
        total_maximum_hours=total_maximum_hours,
        effort_available_items=effort_available_items,
        effort_unavailable_items=effort_unavailable_items,
        roadmap=response_items,
        phases=refresh_roadmap_phases(roadmap),
    )


def roadmap_steps(partial, missing):
    roadmap_items = []

    for item in partial:
        roadmap_items.append(
            {
                "skill": item.skill,
                "status": "partial",
                "priority": "medium",
                "reason": (
                    "Required skill has partial supporting evidence "
                    "in the resume."
                ),
            }
        )

    for item in missing:
        roadmap_items.append(
            {
                "skill": item.skill,
                "status": "missing",
                "priority": "high",
                "reason": "Required skill is missing from the resume.",
            }
        )

    return roadmap_items


def build_learning_roadmap(
    resume_id: int,
    job_id: int,
    session: Session,
) -> JobLearningRoadmapResponse:
    """
    Return an existing persisted roadmap or create one from skill-gap data.
    """
    roadmap_repository = LearningRoadmapRepository(session)

    persisted_roadmap = (
        roadmap_repository.get_by_resume_and_job(
            resume_id=resume_id,
            job_id=job_id,
        )
    )

    if persisted_roadmap is not None:
        return _response_from_persisted_roadmap(
            persisted_roadmap,
        )

    skill_gap = get_skill_gap(
        resume_id=resume_id,
        job_id=job_id,
        session=session,
    )

    roadmap_items = roadmap_steps(skill_gap.partial, skill_gap.missing)

    persisted_roadmap = roadmap_repository.create(
        resume_id=skill_gap.resume_id,
        job_id=skill_gap.job_id,
    )

    for item in roadmap_items:
        roadmap_repository.add_item(
            roadmap=persisted_roadmap,
            skill=item["skill"],
            skill_gap_status=item["status"],
            priority=item["priority"],
            reason=item["reason"],
        )

    return _response_from_persisted_roadmap(
        persisted_roadmap,
    )