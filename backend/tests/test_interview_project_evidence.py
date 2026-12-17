import json
from types import SimpleNamespace as Obj

from app.models.resume import ProjectEntry, StructuredResume
from app.models.interview_blueprint import InterviewBlueprintConfig
from app.services.interview_project_evidence import project_claims, project_evidence
from app.services.interview_blueprint_service import _blueprint_rubric, _llama_blueprint
from app.services.llm.interview_llama import grade_answer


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
            return json.dumps({"source": "routes.py:1", "proposal": "I would add automated load testing."})
        fields = kwargs["response_schema"]["properties"]
        rows = {key: dict(sentence="0", rating=fields[key]["properties"]["rating"]["enum"][2], reason="The design lacks concrete detail.", improve="Add details about scaling.")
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
    assert "FastAPI" in prompts[1] and "unicorn" in prompts[1]
    assert "routes.py:1" in payload["better_answer"]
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
