from __future__ import annotations

from types import SimpleNamespace
import pytest

from app.models.interview_blueprint import InterviewBlueprintConfig
from app.models.resume import StructuredResume
from app.models.skills import CategorizedSkillResult
from app.services.interview_blueprint_service import (
    _validate_grounding,
    build_deterministic_interview_blueprint_payload,
)


def test_build_deterministic_interview_blueprint_payload_grounded():
    job = SimpleNamespace(
        title="Full Stack Engineer",
        description="Design and implement FastAPI backend services and React interfaces.",
        responsibilities=["Build high-throughput APIs", "Maintain PostgreSQL schemas"],
        required_skills=["FastAPI", "Python", "React"],
        preferred_skills=["Docker", "Redis"],
    )

    resume = StructuredResume(
        projects=[
            "NagarSetu — AI-Powered Civic Issue Reporting System | FastAPI, React, PostgreSQL, PyTorch",
            "DevCollab — Distributed Real-Time Pair Programming Tool",
        ],
        skills=[],
        experience=[
            "Student Developer Community (SDC), Medicaps University Nov 2025 – Present",
            "Backend Engineering Intern at TechFlow Jun 2025 – Aug 2025",
        ],
        education=["B.Tech Computer Science and Engineering, Medicaps University"],
        certifications=["AWS Certified Developer Associate"],
    )

    cat_skills = CategorizedSkillResult(
        skills=[
            {"name": "FastAPI", "category": "Framework / Library"},
            {"name": "Python", "category": "Programming Language"},
            {"name": "React", "category": "Framework / Library"},
            {"name": "PostgreSQL", "category": "Database"},
        ]
    )

    cfg = InterviewBlueprintConfig(question_count=5, duration_minutes=30)
    payload = build_deterministic_interview_blueprint_payload(
        config=cfg,
        job=job,
        structured_resume=resume,
        categorized_skills=cat_skills,
    )

    # Must pass the strict grounding validation
    _validate_grounding(payload, config=cfg, job=job, structured_resume=resume)

    assert len(payload.questions) == 5
    assert sum(c.weight_percent for c in payload.competencies) == 100
    assert sum(r.weight_percent for r in payload.rubric) == 100

    # Question 1: NagarSetu project deep dive
    assert "NagarSetu" in payload.questions[0].question
    assert "NagarSetu" in payload.questions[0].supporting_resume_evidence

    # Question 2: Technical stack deep dive
    assert "FastAPI" in payload.questions[1].question
    assert payload.questions[1].supporting_resume_evidence == "FastAPI"

    # Question 3: Experience
    assert "Student Developer Community" in payload.questions[2].question
