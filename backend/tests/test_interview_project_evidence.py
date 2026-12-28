import json
from types import SimpleNamespace as Obj

from app.models.resume import ProjectEntry, StructuredResume
from app.models.interview_blueprint import InterviewBlueprintConfig
from app.services.interview_project_evidence import project_claims, project_evidence
from app.services.interview_blueprint_service import _blueprint_rubric, _llama_blueprint
from app.services.llm.interview_llama import grade_answer, _question_text, _changes_scenario


def test_project_context_is_scoped_and_inherited():
    claim = "Demo API github.com/example/demo"
    resume = StructuredResume(project_entries=[ProjectEntry(raw_text=claim)])
    assert project_claims(resume, "example/demo") == claim
    assert not project_claims(resume, "someone/demo")
    snippet = dict(repo="example/demo", file_path="routes.py", code="app = FastAPI()")
    other = dict(repo="someone/demo", file_path="wrong.py", code="OTHER")
    bp = Obj(github_context={
        "project_claims": {"example/demo": claim},
        "dossiers": [
            dict(repo_full_name="someone/demo", code_snippets=[other]),
            dict(repo_full_name="example/demo", code_snippets=[snippet, other]),
        ],
    })
    source = Obj(blueprint=bp, supporting_resume_evidence=claim, code_context=None)
    followup = Obj(is_follow_up=True, parent_question=Obj(blueprint_question=source))
    context = project_evidence(followup)
    assert context["resume_claim"] == claim
    assert context["code_excerpts"] == {"routes.py:1": "app = FastAPI()"}
    assert "OTHER" not in json.dumps(context)


def test_resume_only_questions_exclude_consistency():
    config = InterviewBlueprintConfig(question_count=1)
    job = Obj(title="Engineer", required_skills=[])
    provider = Obj(generate_structured=lambda **kw: '{"q-1":"How did you design the API?"}')
    resume = StructuredResume(projects=["Demo API"])
    result = json.loads(_llama_blueprint(provider, config, job, resume, [], False))
    ids = result["questions"][0]["rubric_criteria"]
    assert "project_consistency" not in ids
    assert sum(c["weight_percent"] for c in result["rubric"] if c["criterion_id"] in ids) == 75


def test_example_cannot_copy_candidate_claims():
    job = Obj(title="Backend Engineer")
    _, competencies, criteria = _blueprint_rubric(InterviewBlueprintConfig(), job)
    assert [c.weight_percent for c in criteria] == [30, 25, 15, 10, 10, 10]
    prompts = []

    def generate(**kwargs):
        prompts.append(kwargs["prompt"])
        if len(prompts) == 1:
            return json.dumps({
                "source": "routes.py:1", "explanation": "It constructs a FastAPI app.",
                "proposal": "I would add automated load testing.",
                "verification": "Compare response latency under identical load.",
            })
        fields = kwargs["response_schema"]["properties"]
        if "verdict" in fields:
            return '{"verdict":"partially correct"}'
        rows = {key: dict(sentence="0", rating="2 - limited", reason="The design lacks concrete detail.", improve="Add details about scaling.")
                for key in fields if key != "strength"}
        rows["strength"] = "Clear wording."
        return json.dumps(rows)

    payload = json.loads(grade_answer(
        Obj(generate_structured=generate), answer=Obj(id=1, answer="I deployed a unicorn."),
        question=Obj(id=9, question="Explain the API", assessment_objective="Architecture"),
        competency=competencies[0], criteria=criteria, job=job, parent_question=None, parent_answer=None,
        project={"code_excerpts": {"routes.py:1": "app=FastAPI()"}},
    ))
    assert "FastAPI" in prompts[0] and "unicorn" not in prompts[0]
    assert json.loads(prompts[1])["trusted_reference"].endswith("Evidence: app=FastAPI()")
    assert "FastAPI" in prompts[2] and "unicorn" in prompts[2]
    assert "routes.py:1" in payload["better_answer"]
    assert "Compare response latency" in payload["better_answer"]
    assert payload["criterion_evaluations"][0]["score"] == 2


def test_github_token_is_transient():
    config = InterviewBlueprintConfig(github_token="private-value")
    assert "private-value" not in repr(config)
    assert "github_token" not in config.model_dump()


def test_follow_up_without_project_does_not_use_unrelated_repository():
    source = Obj(supporting_resume_evidence="Personal experience with API design", code_context=None)
    context = project_evidence(source, Obj(github_context={
        "dossiers": [dict(repo_full_name="other/demo", code_snippets=[
            dict(file_path="a.py", code="secret", repo="other/demo")
        ])]
    }))
    assert "code_excerpts" not in context
    assert "secret" not in str(context)


def test_mixed_interview_isolates_project_and_rotates_skills():
    prompts = []

    def generate(**kwargs):
        prompts.append(json.loads(kwargs["prompt"]))
        key = next(iter(kwargs["response_schema"]["properties"]))
        subject = prompts[-1].get("identifier", prompts[-1]["skill"])
        return json.dumps({key: f"How would you test {subject} for invalid input?"})

    snippet = Obj(model_dump=lambda **kwargs: dict(file_path="orders.py", code="def save_order(): pass"))
    repo = Obj(repo_full_name="demo/orders", code_snippets=[snippet] * 4)
    resume = StructuredResume(skills=["Python", "SQL", "React", "Python"], projects=["Orders"])
    job = Obj(title="Engineer", required_skills=["Redis", "SQL"])
    result = json.loads(_llama_blueprint(Obj(generate_structured=generate),
                        InterviewBlueprintConfig(question_count=5), job, resume, [repo], False))
    first, *rest = result["questions"]
    assert first["code_context"]["file_path"] == "orders.py"
    assert prompts[0]["identifier"] == "save_order"
    assert len(prompts) == 5
    assert all("excerpt" not in p for p in prompts[1:])
    assert {q["target_competency"] for q in rest} == {"Redis", "SQL", "React", "Python"}
    assert rest[0]["supporting_resume_evidence"] is None
    assert all("project_ownership" not in q["rubric_criteria"] for q in rest)
    assert "resume_claim" not in project_evidence(Obj(**rest[1]))


def test_preserve_model_task_when_normalizing_question_punctuation():
    assert _question_text("Design a test for concurrent requests.") == "How would you design a test for concurrent requests?"
    assert _question_text("How does the interceptor work??") == "How does the interceptor work?"
    assert _question_text("An incomplete fragment") == "An incomplete fragment"


def test_reject_invented_metrics_and_inverted_error():
    assert _changes_scenario("How would you cut latency by 90%?", "Measure latency")
    assert _changes_scenario("Why so many false positives?", "The model misses every fraud case")
    assert not _changes_scenario("Why is 99% misleading?", "99% accuracy but misses every fraud case")


def test_refusal_gets_zero_without_credit_from_reference(monkeypatch):
    from app.services.llm import interview_llama
    sources = [{"url": "https://docs.example.org", "passage": "Blocking calls can stall other tasks."}]
    monkeypatch.setattr(interview_llama, "documentation", lambda *_: sources)
    job = Obj(title="Backend Engineer")
    _, competencies, criteria = _blueprint_rubric(InterviewBlueprintConfig(), job)
    question = Obj(id=9, assessment_objective="Concurrency", question="Why is a blocking HTTP call in an async FastAPI endpoint slow?")
    prompts = []

    def generate(**kwargs):
        prompts.append(kwargs["prompt"])
        return json.dumps({
            "direct_answer": "A synchronous call blocks the event loop.",
            "mechanism": "Other tasks have to wait.",
            "solution": "Use an asynchronous client.",
            "verification": "Compare latency under load.",
        })

    payload = json.loads(grade_answer(
        Obj(generate_structured=generate), answer=Obj(id=1, answer="Why do I care?!"),
        question=question, competency=competencies[0], criteria=criteria, job=job,
        parent_question=None, parent_answer=None,
    ))
    assert len(prompts) == 1 and "Why do I care" not in prompts[0]
    assert json.loads(prompts[0])["sources"]["documentation"] == sources
    assert not payload["strengths"]
    assert all(row["score"] == 0 and not row["evidence_excerpts"]
               for row in payload["criterion_evaluations"])
    assert "Compare latency under load" in payload["better_answer"]


def test_short_answers_are_not_refusals():
    from app.services.llm.interview_llama import is_non_answer

    assert is_non_answer("I don’t know.")
    assert not is_non_answer("I don't know the library, but synchronous calls block the event loop.")
    assert not is_non_answer("O(1)")


def test_missing_citations_cannot_earn_points_or_strengths():
    job = Obj(title="Engineer")
    _, competencies, criteria = _blueprint_rubric(InterviewBlueprintConfig(), job)

    def generate(**kwargs):
        fields = kwargs["response_schema"]["properties"]
        if "verdict" in fields:
            return '{"verdict":"correct"}'
        if "direct_answer" in fields:
            return json.dumps({key: "Explain how a transaction preserves consistency." for key in fields})
        return json.dumps({
            "strength": "Strong answer.",
            **{c.criterion_id: dict(sentence="none", rating="5 - excellent",
                                    reason="Good answer.", improve="Provide an example.") for c in criteria},
        })

    result = json.loads(grade_answer(
        Obj(generate_structured=generate), answer=Obj(id=1, answer="Blue sky"),
        question=Obj(id=1, question="Explain transactions", assessment_objective="SQL"),
        competency=competencies[0], criteria=criteria, job=job, parent_question=None, parent_answer=None,
    ))
    assert not result["strengths"]
    assert all(row["score"] == 0 for row in result["criterion_evaluations"])


def test_model_answer_reuses_saved_reference_without_new_generation():
    from unittest.mock import Mock
    from app.services.interview_model_answer_service import InterviewModelAnswerService
    from app.repositories.interview_evaluation_repository import InterviewEvaluationRepository
    from unittest.mock import patch

    db = Mock()
    question = Obj(id=10, target_competency="FastAPI", question="Explain async HTTP.")
    db.get.side_effect = [Obj(id=1), Obj(session_id=1, question_record=question, answer="Why do I care?")]
    saved = Obj(better_answer="Use an asynchronous HTTP client.", improvement_areas=["Explain I/O."], strengths=[])
    with patch.object(InterviewEvaluationRepository, "get_by_answer_id", return_value=saved):
        result = InterviewModelAnswerService(db).generate_for_answer(1, 2)
    assert result.model_answer == saved.better_answer
    assert not result.key_strengths_demonstrated


def test_incorrect_claim_limits_credit_across_skills(monkeypatch):
    from app.services.llm import interview_llama as llama

    job = Obj(title="Developer")
    _, competencies, criteria = _blueprint_rubric(InterviewBlueprintConfig(), job)
    question = Obj(id=1, question="What does a transaction do?")
    monkeypatch.setattr(llama, "documentation", lambda *_: [])
    monkeypatch.setattr(llama, "prepared_or_generate", lambda *_:
                        "Example answer: It groups changes. More detail.\nProposed improvement: Test rollback.")

    def generate(**kwargs):
        fields = kwargs["response_schema"]["properties"]
        if "verdict" in fields:
            assert "Test rollback." in json.loads(kwargs["prompt"])["trusted_reference"]
            return '{"verdict":"incorrect"}'
        assert fields["technical_correctness"]["properties"]["rating"]["enum"] == ["0 - wrong or absent"]
        return json.dumps({
            "strength": "clear",
            **{c.criterion_id: dict(sentence="0",
                                    rating=fields[c.criterion_id]["properties"]["rating"]["enum"][-1],
                                    reason="Factual mismatch.", improve="Explain rollback.")
               for c in criteria},
        })

    result = json.loads(grade_answer(
        Obj(generate_structured=generate), answer=Obj(id=1, answer="It deletes tables."),
        question=question, competency=competencies[0], criteria=criteria, job=job,
        parent_question=None, parent_answer=None,
    ))
    assert max(row["score"] for row in result["criterion_evaluations"]) == 1
    assert not result["strengths"]
