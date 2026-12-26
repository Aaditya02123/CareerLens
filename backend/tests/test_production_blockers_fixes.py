from __future__ import annotations

import json
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.core.init_db  # noqa: F401
from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.main import app
from app.models.interview_blueprint import BlueprintCompetency, InterviewBlueprint
from app.models.interview_execution import (
    InterviewExecutionSession,
    InterviewExecutionStatus,
    InterviewSessionAnswer,
    InterviewSessionQuestion,
)
from app.models.interview_scorecard import (
    CriterionEvaluation,
    InterviewAnswerEvaluation,
    InterviewScorecard,
    ScorecardStatus,
)
from app.models.interview_session import InterviewSession
from app.models.jobs import Job
from app.models.learning_roadmap_db import LearningRoadmap, LearningRoadmapItem
from app.models.resume import Resume
from app.models.user import User
from app.services import interview_evaluation_scorecard_service as scorecard_module
from app.services.interview_evaluation_scorecard_service import (
    InterviewEvaluationScorecardService,
)
from app.services.interview_model_answer_service import calculate_delivery_metrics
from app.services.interview_roadmap_service import InterviewRoadmapSyncService
from app.services.skill_extractor import extract_skills


def _memory_db():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(
        bind=engine,
        tables=[
            User.__table__,
            Job.__table__,
            Resume.__table__,
            InterviewSession.__table__,
            InterviewBlueprint.__table__,
            BlueprintCompetency.__table__,
            InterviewExecutionSession.__table__,
            InterviewSessionQuestion.__table__,
            InterviewSessionAnswer.__table__,
            InterviewAnswerEvaluation.__table__,
            CriterionEvaluation.__table__,
            InterviewScorecard.__table__,
            LearningRoadmap.__table__,
            LearningRoadmapItem.__table__,
        ],
    )
    return sessionmaker(bind=engine)()


def test_skill_extractor_handles_negations_and_expanded_pilot_skills():
    retrieval = extract_skills("Built a retrieval system with SQL, FAISS and LangChain")
    assert set(retrieval.skills) == {"SQL", "FAISS", "LangChain"}

    negated = extract_skills("I have never used Docker")
    assert negated.skills == []

    mixed = extract_skills(
        "I have never used Docker, but I built a Python REST API with FastAPI and SQLAlchemy."
    )
    assert "Docker" not in mixed.skills
    assert {"Python", "FastAPI", "SQLAlchemy", "REST API"}.issubset(set(mixed.skills))


def test_delivery_metrics_does_not_fabricate_wpm_when_duration_is_missing():
    unmeasured = calculate_delivery_metrics("We built an idempotent FastAPI worker pool.", duration_seconds=None)
    assert unmeasured.wpm is None
    assert "unavailable" in unmeasured.pacing_rating.lower()

    measured = calculate_delivery_metrics("word " * 40, duration_seconds=20.0)
    assert measured.wpm == 120


def test_scorecard_normalizes_criterion_subsets_to_five_point_scale(monkeypatch):
    question = SimpleNamespace(
        id=11,
        blueprint_question_id=21,
        question="Design a retry queue.",
        question_category="technical",
        difficulty="medium",
        target_competency="Reliability",
        assessment_objective="Assess retries",
        relevance_reason="Required",
        rubric_criteria=["reliability_subset"],
        is_follow_up=False,
        parent_question_id=None,
    )
    answer = SimpleNamespace(
        id=101,
        session_id=7,
        session_question_id=11,
        answer="Use exponential backoff with idempotency keys.",
    )
    record = SimpleNamespace(id=7, blueprint_id=4, questions=[question], answers=[answer])
    criterion = SimpleNamespace(
        criterion_id="reliability_subset",
        name="Reliability Subset",
        description="Subset weighted 40 in blueprint",
        weight_percent=40,
        scale_min=0,
        scale_max=5,
    )
    blueprint = SimpleNamespace(
        id=4,
        resume_id=3,
        job_id=9,
        questions=[SimpleNamespace(id=21, rubric_criteria=["reliability_subset"])],
        competencies=[SimpleNamespace(name="Reliability", description="D", weight_percent=100)],
        rubric=[criterion],
    )
    analysis = SimpleNamespace(
        structured_resume={"skills": ["Python"]},
        categorized_skills={"skills": [{"name": "Python", "category": "Programming Language"}]},
    )
    job = SimpleNamespace(title="BE", description="APIs", required_skills=["Python"], preferred_skills=[])

    persisted = {}

    class FakeEvalRepo:
        def __init__(self, session):
            pass

        def get_by_answer_id(self, sid, aid):
            return None

        def list_by_session_id(self, sid, *, for_update=False):
            return []

        def persist_evaluation(self, **kwargs):
            persisted.update(kwargs)
            return SimpleNamespace(
                id=1,
                session_id=kwargs["session_id"],
                answer_id=kwargs["answer_id"],
                question_id=kwargs["question_id"],
                competency_reference=kwargs["competency_reference"],
                weighted_score=kwargs["weighted_score"],
                strengths=kwargs["strengths"],
                improvement_areas=kwargs["improvement_areas"],
                actionable_feedback=kwargs["actionable_feedback"],
                evaluation_status="complete",
                criteria=[],
                created_at="2026-12-03T00:00:00Z",
                updated_at="2026-12-03T00:00:00Z",
                provider_name=kwargs["provider_name"],
            )

    monkeypatch.setattr(scorecard_module, "InterviewExecutionRepository", lambda s: SimpleNamespace(get_by_id=lambda sid: record))
    monkeypatch.setattr(scorecard_module, "InterviewBlueprintRepository", lambda s: SimpleNamespace(get_by_id=lambda bid: blueprint))
    monkeypatch.setattr(scorecard_module, "ResumeAnalysisRepository", lambda s: SimpleNamespace(get_by_resume_id=lambda rid: analysis))
    monkeypatch.setattr(scorecard_module, "JobRepository", lambda s: SimpleNamespace(get_by_id=lambda jid: job))
    monkeypatch.setattr(scorecard_module, "InterviewEvaluationRepository", FakeEvalRepo)

    perfect_provider = SimpleNamespace(
        generate=lambda system_prompt, prompt: json.dumps(
            {
                "answer_id": 101,
                "question_id": 11,
                "competency_reference": "Reliability",
                "criterion_evaluations": [
                    {
                        "criterion_id": "reliability_subset",
                        "criterion_name": "Reliability Subset",
                        "score": 5,
                        "explanation": "Nailed backoff and idempotency.",
                        "evidence_excerpts": ["exponential backoff with idempotency keys"],
                        "improvement_suggestion": "None needed.",
                    }
                ],
                "strengths": ["Strong design."],
                "improvement_areas": [],
                "actionable_feedback": [],
                "evaluation_status": "complete",
            }
        )
    )

    result = InterviewEvaluationScorecardService(object()).evaluate_answer(
        session_id=7,
        answer_id=101,
        provider=perfect_provider,
    )
    assert float(result.weighted_score) == 5.0
    assert float(persisted["weighted_score"]) == 5.0


def test_roadmap_sync_does_not_invent_gaps_for_high_scoring_or_unevaluated_student():
    db = _memory_db()
    user = User(id=1, email="cand@careerlens.dev", name="Candidate")
    job = Job(id=1, title="Backend Engineer", company="Acme", description="FastAPI", source="manual")
    resume = Resume(id=1, user_id=1, original_filename="r.pdf", stored_filename="r.pdf", content_type="application/pdf")
    bp = InterviewBlueprint(
        id=1, resume_id=1, job_id=1, target_role="Backend Engineer",
        interview_type="technical", difficulty="medium", duration_minutes=20, question_count=1,
    )
    comp = BlueprintCompetency(
        id=1, blueprint_id=1, name="System Design", description="D", category="technical", weight_percent=100,
    )
    sess = InterviewExecutionSession(
        id=10, blueprint_id=1, status=InterviewExecutionStatus.COMPLETED, total_questions=1, answered_questions=1,
    )
    sc = InterviewScorecard(
        id=1, session_id=10, status=ScorecardStatus.COMPLETE, overall_score=4.8,
        strengths=["Excellent clarity"], improvement_areas=[],
    )
    db.add_all([user, job, resume, bp, comp, sess, sc])
    db.commit()

    res = InterviewRoadmapSyncService(db).sync_gaps_to_roadmap(10)
    assert res["added_count"] == 0
    assert res["added_skills"] == []


def test_legacy_and_adaptive_routes_enforce_object_ownership(monkeypatch):
    db = _memory_db()
    owner = User(id=1, email="owner@careerlens.dev", name="Owner")
    other = User(id=2, email="other@careerlens.dev", name="Other")
    job = Job(id=1, title="BE", company="Co", description="Desc", source="manual")
    resume = Resume(id=1, user_id=1, original_filename="r.pdf", stored_filename="r.pdf", content_type="application/pdf")
    legacy_session = InterviewSession(id=55, user_id=1, resume_id=1, job_id=1, status="active")
    db.add_all([owner, other, job, resume, legacy_session])
    db.commit()

    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: other

    try:
        with TestClient(app) as client:
            assert client.get("/interview-sessions/55/questions").status_code == 403
            assert client.get("/interview-sessions/55/progress").status_code == 403
            assert client.get("/interview-sessions/55/report").status_code == 403
            assert client.post("/interview-sessions/55/answers/1/evaluate").status_code == 403
    finally:
        app.dependency_overrides.clear()
