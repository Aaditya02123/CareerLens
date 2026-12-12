"""Regression for false recruiter ratings during a provider outage."""
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "backend" / "tests"))
sys.path.insert(0, str(root / "backend"))
import pytest
import app.core.init_db  # Register all ORM relationships during isolated collection.
from test_interview_evaluation_scorecard_service import evaluation_context
from app.services.llm.ollama_generator import OllamaProviderUnavailableError
from app.services import interview_evaluation_scorecard_service as scorecard


def test_unavailable_provider_leaves_answer_pending(evaluation_context, monkeypatch):
    def offline():
        raise OllamaProviderUnavailableError("Ollama is offline")

    monkeypatch.setattr(scorecard, "get_ollama_generation_provider", offline)
    with pytest.raises(OllamaProviderUnavailableError):
        scorecard.InterviewEvaluationScorecardService(object()).evaluate_answer(session_id=7, answer_id=101)



def test_invalid_translation_stays_pending(evaluation_context, monkeypatch):
    provider = scorecard.OllamaGenerationProvider()
    monkeypatch.setattr(type(provider), "generate_structured", lambda *args, **kwargs: "{}")
    with pytest.raises(scorecard.InterviewEvaluationProviderError, match="translation"):
        scorecard.InterviewEvaluationScorecardService(object()).evaluate_answer(
            session_id=7, answer_id=101, provider=provider
        )


def test_technical_scores_require_grounded_references():
    from test_interview_evaluation_scorecard_service import _provider_payload

    payload = scorecard.ProviderAnswerEvaluation.model_validate_json(_provider_payload())
    payload.technical_evidence = scorecard.TechnicalEvidence(
        correct_mechanism=1, second_distinct_mechanism=2, outcome=2,
        verification=3, explicit_tradeoff=0, measured_comparison=0,
    )
    statements = ["validate request data", "before persistence", "verified via test"]
    scorecard._apply_technical_anchors(payload, statements)
    assert [item.score for item in payload.criterion_evaluations] == [4, 3]
    assert statements[2] in payload.criterion_evaluations[1].evidence_excerpts
    payload.technical_evidence.verification = 4
    with pytest.raises(scorecard.InterviewEvaluationProviderError, match="references"):
        scorecard._apply_technical_anchors(payload, statements)


def test_late_follow_up_cannot_reorder_saved_answers(monkeypatch):
    from test_adaptive_interview_service import (
        AdaptiveInterviewService, AdaptiveQuestionError, FakeProvider, adaptive_context, ask_payload,
    )
    from types import SimpleNamespace

    repository = adaptive_context.__wrapped__(monkeypatch)
    repository.record.answers.append(SimpleNamespace(session_question_id=2, conversation_order=2))
    with pytest.raises(AdaptiveQuestionError, match="moved past"):
        AdaptiveInterviewService(object()).decide_after_answer(
            session_id=7, parent_question_id=1, provider=FakeProvider(ask_payload())
        )
    assert not repository.decisions


def test_candidate_feedback_omits_internal_thresholds():
    feedback = "Explain the locking trade-off; correctness cannot exceed 4."
    assert scorecard.candidate_feedback(feedback) == "Explain the locking trade-off."
    assert scorecard.candidate_feedback("Latency fell to 4 ms.") == "Latency fell to 4 ms."
