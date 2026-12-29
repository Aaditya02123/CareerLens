"""Personal evidence is derived from owned records. No practice event rewrites a resume."""
from typing import Annotated

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictInt, model_validator
from app.models.jobs import Job
from app.models.learning_roadmap_db import LearningRoadmapItem
from app.repositories import evidence
from app.repositories.auth_repository import current_time
from app.repositories.resume_analysis_repository import ResumeAnalysisRepository
from app.services.skill_categorizer import categorize_skills
from app.services.matching_service import match_requirements
from app.services.skill_gap_service import missing_skill
from app.services.learning_roadmap_service import roadmap_steps

Label = Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[^\x00-\x1f]+$")]


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    resume_id: StrictInt = Field(gt=0)
    target: StrictInt | None = Field(None, gt=0)
    skills: list[Label] | None = Field(None, max_length=200)
    notes: dict[Label, Annotated[str, Field(max_length=500, pattern=r"^[^\x00]+$")]] = Field(default_factory=dict)
    revision: StrictInt | None = None

    @model_validator(mode="after")
    def check(self):
        names = self.skills or []
        if len({s.casefold() for s in names}) != len(names) or self.notes.keys() - set(names):
            raise ValueError("Check skills and supporting notes.")
        if self.skills is not None and self.revision is None:
            raise ValueError("A revision is required for corrections.")
        return self


def refresh_plans(db, analysis):
    for plan, job in evidence.plans(db, analysis.resume_id):
        _, gaps, _ = match_requirements(analysis.categorized_skills, job.required_skills or [])
        remaining = {name.casefold():name for name in gaps}
        for item in list(plan.items):
            if remaining.pop(item.skill.casefold(), None) is not None:
                continue
            if item.progress_status == "not_started" and item.reason.startswith("Required skill"):
                plan.items.remove(item)
        for step in roadmap_steps([], [missing_skill(s) for s in remaining.values()]):
            plan.items.append(LearningRoadmapItem(skill=step["skill"], skill_gap_status=step["status"],
                              priority=step["priority"], reason=step["reason"]))
        plan.phases = None


def save(db, uid, data):
    row = evidence.select_version(db, uid, data.resume_id)
    if not row:
        raise HTTPException(404, "Analyze this version before selecting it.")
    review = dict(row.review or {})
    if "target" not in review:
        review["target"] = evidence.previous_target(db, uid, row.resume)
    if "target" in data.model_fields_set:
        if data.target and not db.get(Job, data.target):
            raise HTTPException(404, "Job unavailable.")
        review["target"] = data.target
    if data.skills is not None:
        if review.get("revision", 0) != data.revision:
            raise HTTPException(409, "This review has changed. Reload before editing.")
        review.setdefault("original", [s["name"] for s in row.categorized_skills.get("skills", [])])
        review.update(skills=data.skills, notes=data.notes, revision=data.revision+1)
        raw = review.setdefault("parsed", row.structured_resume.get("skills", []))
        active = {s.casefold() for s in data.skills}
        row.structured_resume = {**row.structured_resume, "skills":[s for s in raw if s.casefold() in active]}
        row.categorized_skills = categorize_skills(data.skills).model_dump(mode="json")
        refresh_plans(db, row)
    row.review = review
    db.commit()
    return profile(db, uid)


def profile(db, uid):
    analysis = ResumeAnalysisRepository(db).latest_for_user(uid)
    review = analysis.review or {} if analysis else {}
    skills = [s["name"] for s in analysis.categorized_skills.get("skills", [])] if analysis else []
    target = db.get(Job, review["target"]) if review.get("target") else None
    learning, grades, campus = evidence.activities(db, uid)
    completed, results, drives = set(), {}, []
    for skill, state in learning:
        if state == "completed":
            completed.add(skill)
    for skill, score in grades:
        results[skill] = round(score*20, 1)
    for spec, done, attempts in campus:
        completed.update(done)
        if attempts:
            drives.append(dict(company=spec["company"], score=attempts[-1]["score"]))
    gaps, recommendations = [], []
    if target:
        matched, gaps, _ = match_requirements(analysis.categorized_skills, target.required_skills or [])
        for name in matched:
            if name not in review.get("notes", {}):
                recommendations.append(f"Support {name} with a specific responsibility and a measurable result for {target.title}.")
    for name in gaps:
        if name in completed:
            recommendations.insert(0, f"Attach a project demonstrating {name} before adding it to your resume.")
        else:
            recommendations.append(f"Practice {name} for {target.title} and document what you build.")
    for name, score in results.items():
        if score < 60:
            recommendations.insert(0, f"Revisit {name} and retry a question. Your last evaluation was {score:g}/100.")
    opportunities = [dict(org=r.org, id=r.id, institution=r.name, roles=r.spec["roles"],
                          company=r.spec["company"], deadline=r.spec["deadline"])
                     for r in evidence.assigned_drives(db, uid) if r.spec["deadline"] > current_time()]
    return dict(opportunities=opportunities, resume_id=analysis.resume_id if analysis else None, skills=skills,
                analysis=dict(structured_resume=analysis.structured_resume,
                              categorized_skills=analysis.categorized_skills) if analysis else None,
                original=review.get("original",skills), notes=review.get("notes",{}),
                revision=review.get("revision",0), target=target.id if target else None,
                title=target.title if target else None, company=target.company if target else None, gaps=gaps, completed=sorted(completed),
                interviews=results, assessments=drives, recommendations=recommendations[:5])
