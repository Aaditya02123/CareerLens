from io import BytesIO
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

import app.core.init_db  # register ORM relationships
from app.models.interview_blueprint import BlueprintQuestion, InterviewBlueprintConfig
from app.models.interview_execution import (
    CodeRunRequest, InterviewCodeSubmission, InterviewExecutionSession,
    InterviewExecutionStatus, InterviewSessionAnswer, InterviewSessionQuestion,
)
from app.models.interview_scorecard import InterviewAnswerEvaluation
from app.services import code_execution_service as code, interview_speech_service as speech
from app.services.interview_evaluation_scorecard_service import fit_summary


def test_thresholds():
    config = InterviewBlueprintConfig()
    assert fit_summary(None, config)["recommendation_tier"] is None
    assert fit_summary(3.5, config)["recommendation_tier"] == "Strong Fit"
    assert fit_summary(2.5, config)["recommendation_tier"] == "Neutral"
    assert fit_summary(2.49, config)["recommendation_tier"] == "Not Recommended"
    assert fit_summary(3.5, InterviewBlueprintConfig(fit_threshold_strong=80))["recommendation_tier"] == "Neutral"
    with pytest.raises(ValueError):
        InterviewBlueprintConfig(fit_threshold_neutral=70)
    with pytest.raises(ValueError):
        CodeRunRequest(language="python", source_code="pass", passed_tests=10)


def webm_recording():
    import av
    out = BytesIO()
    with av.open(out, mode="w", format="webm") as media:
        stream = media.add_stream("libopus", rate=48000)
        stream.codec_context.layout = "mono"
        frame = av.AudioFrame(format="s16", layout="mono", samples=72000)
        frame.sample_rate = 48000
        frame.planes[0].update(bytes(frame.planes[0].buffer_size))
        for packet in stream.encode(frame) + stream.encode(None):
            media.mux(packet)
    return out.getvalue()


def test_recording_duration():
    assert speech.recording_seconds(webm_recording(), "audio/webm") == 2
    with pytest.raises(speech.InterviewExecutionAnswerError):
        speech.recording_seconds(b"not audio", "audio/webm")


def test_answer_evidence(monkeypatch):
    engine = create_engine("sqlite://")
    monkeypatch.setattr(engine.dialect.type_compiler_instance, "visit_JSONB",
                        lambda *args, **kwargs: "JSON", raising=False)
    for model in (BlueprintQuestion, InterviewExecutionSession, InterviewSessionQuestion, InterviewSessionAnswer,
                  InterviewCodeSubmission, InterviewAnswerEvaluation):
        model.__table__.create(engine)
    monkeypatch.setenv("DEEPGRAM_API_KEY", "test")
    alt = {"transcript": "Hello", "words": [
        {"word": "hello", "start": 0.123, "end": 0.85, "speaker": 0}
    ]}
    monkeypatch.setattr(speech, "post_json", lambda *args: {
        "results": {"channels": [{"alternatives": [alt]}]}
    })
    monkeypatch.setenv("PISTON_URL", "https://runner.example")
    monkeypatch.setenv("PISTON_TOKEN", "x"*32)
    monkeypatch.setenv("PISTON_VERIFIED_RUNTIMES", '{"python":"3.12.0"}')
    monkeypatch.setattr("app.repositories.coding.linked_suite", lambda *_: SimpleNamespace(
        result=dict(language="python", source_code="print(1)", version="3.12.0"),
        statement={"samples":[{"expected":"1"}]}, suite=[{"expected":"2"}]))
    monkeypatch.setattr(code, "post_json", lambda *args: {
        "version":"3.12.0", "run": {"code": 0, "stdout": "1\n", "stderr": "", "wall_time": 12}
    })
    with Session(engine) as db:
        session = InterviewExecutionSession(
            id=1, blueprint_id=1, status=InterviewExecutionStatus.IN_PROGRESS,
            total_questions=1, questions=[InterviewSessionQuestion(
                id=2, question_order=1, conversation_order=1, blueprint_question_id=42,
                question="Count", question_category="technical", difficulty="easy",
                target_competency="Python", assessment_objective="Count", relevance_reason="Test"
            )],
        )
        db.add(session)
        db.commit()
        audio = SimpleNamespace(content_type="audio/webm", file=BytesIO(webm_recording()))
        answer = speech.submit_audio(db, 1, 2, audio, "notes").answers[0]
        assert answer.speech_words == [{"word": "hello", "start_ms": 123, "end_ms": 850, "speaker": 0}]
        assert answer.answer.startswith("Hello") and answer.answer.endswith("notes")
        request = CodeRunRequest(source_code="print(1)", language="python")
        with pytest.raises(LookupError):
            code.run_code(db, session, 99, request)
        code.run_code(db, session, answer.id, request)
        run = session.answers[0].code_submissions[0]
        assert (run.passed_tests, run.total_tests, run.runtime_ms) == (1, 2, 24)


def test_evidence_migration():
    import runpy
    from pathlib import Path
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy import inspect

    revision = runpy.run_path(str(Path(__file__).parents[1] / "alembic/versions/0003_interview_evidence.py"))
    with create_engine("sqlite://").begin() as conn:
        conn.exec_driver_sql("CREATE TABLE interview_blueprints (id INTEGER PRIMARY KEY)")
        conn.exec_driver_sql("INSERT INTO interview_blueprints VALUES (1)")
        conn.exec_driver_sql("CREATE TABLE interview_execution_answers (id INTEGER PRIMARY KEY)")
        with Operations.context(MigrationContext.configure(conn)):
            revision["upgrade"]()
            revision["upgrade"]()
            assert inspect(conn).has_table("interview_code_submissions")
            assert tuple(conn.exec_driver_sql("SELECT * FROM interview_blueprints").one()) == (1, 70, 50)
            revision["downgrade"]()
            assert not inspect(conn).has_table("interview_code_submissions")


def test_clean_spoken_fillers_preserves_substance():
    assert speech.clean_dictation("Um, I did not uh use a dummy value.") == "I did not use a dummy value."
    assert speech.clean_dictation("Hmm... um!") == ""
