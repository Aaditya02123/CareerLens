import base64
import json
from types import SimpleNamespace as NS
from unittest.mock import Mock

import pytest
import app.main  # register all ORM models

from app.models.interview_blueprint import InterviewBlueprintConfig
from app.models.resume import StructuredResume
from app.services import github_oauth
from app.services.github_repo_service import GitHubRepoService
from app.services.repository_index import build_index
from app.services.interview_blueprint_service import (
    _llama_blueprint, _resolve_repo_dossiers, BlueprintJobDescriptionError,
)
from app.services.project_defence import related
from app.services.llm.interview_llama import decide_follow_up

SHA = "a" * 40
FILES = {
    "app/main.py": """raise RuntimeError('MUST NEVER RUN')
@api.post('/private-route')
def login_user(data):
    try:
        return jwt.encode(data, 'PRIVATE_SENTINEL')
    except ValueError:
        raise
class Account(Base):
    id = Column(int)
""",
    "app/items.py": """def rank_items(items):
    return sorted(items)
def show_items(items):
    return rank_items(items)
""",
    "tests/test_items.py": "def test_rank():\n    assert rank_items([]) == []",
    "web/client.ts": "const getItems = async () => fetch('/items')",
    "web/api.js": "router.get('/items', show_items)",
    "src/App.java": "class App { void process() { try { run(); } catch (Exception e) {} } }",
}


def test_multilanguage_index():
    index = build_index(FILES, FILES, SHA, False)
    assert set(index["coverage"].values()) == {"parsed"}
    symbols = {r["symbol"]: r for r in index["symbols"]}
    assert symbols["login_user"]["endpoint"] == "POST /private-route"
    assert "database" in symbols["Account"]["topics"]
    assert "algorithm" in symbols["rank_items"]["topics"]
    assert "integration" in symbols["getItems"]["topics"]
    assert symbols["router.get"]["endpoint"] == "GET /items"
    assert symbols["process"]["within"] == "App"
    assert "error handling" in symbols["process"]["topics"]
    assert "tests" in symbols["test_rank"]["topics"]
    assert "app/items.py:1" in symbols["show_items"]["possible_links"][0]


@pytest.fixture
def dossier():
    def request(path, token):
        assert token == "test"
        if path == "/repos/demo/project":
            return {"private": True, "fork": True, "default_branch": "main"}
        if "/commits?" in path:
            return [{"sha": SHA}]
        if "/git/trees/" in path:
            return {"tree": [{"type": "blob", "path": f} for f in FILES]}
        assert path.endswith("?ref=" + SHA)
        content = FILES[path.split("/contents/")[1].split("?")[0]]
        return {"content": base64.b64encode(content.encode()).decode()}

    db = Mock()
    db.scalar.return_value = None
    result = GitHubRepoService(db, http_get=request).inspect_repository(
        "demo/project", resume_id=1, github_token="test")
    for data in [result.model_dump_json(), json.dumps(db.add.call_args.args[0].dossier_json)]:
        assert all(word not in data for word in ["PRIVATE_SENTINEL", "private-route", "MUST NEVER RUN"])
    assert result.private and result.authenticity_signals.is_fork
    assert all(s.structural for s in result.code_snippets)
    return result


def test_project_plan_and_claim_retrieval(dossier):
    class Provider:
        def generate_structured(self, prompt, response_schema, **kwargs):
            data = json.loads(prompt)
            assert "fork" not in prompt and "PRIVATE_SENTINEL" not in prompt
            if "answer" in data:
                assert data["reference"]["symbol"] == "login_user"
                return json.dumps(dict(outcome="ask_follow_up", rationale="Verify the flow",
                                       follow_up_question="How would you test login_user on rejection?"))
            key = next(iter(response_schema["properties"]))
            return json.dumps({key: f"How would you explain {data['identifier']} for {data['interview_angle']}?"})

    config = InterviewBlueprintConfig(interview_type="project_based", question_count=6)
    job = NS(title="Engineer", required_skills=["Python"])
    raw = _llama_blueprint(Provider(), config, job, StructuredResume(), [dossier], False)
    questions = json.loads(raw)["questions"]
    assert len({q["target_competency"] for q in questions}) == 6
    assert all(q["category"] == "project_based" and q["code_context"]["commit_sha"] == SHA for q in questions)
    question = NS(**next(q for q in questions if q["code_context"]["symbol"] != "login_user"))
    answer = NS(answer="I implemented authentication")
    saved = dossier.model_dump()
    ref = related({"dossiers": [saved]}, question, answer.answer)
    assert ref["symbol"] == "login_user"
    assert "login_user" in decide_follow_up(Provider(), question, answer, ref)
    for changes in ({"commit_sha": "b"*40}, {"repo_full_name": "demo/other"}):
        assert related({"dossiers": [saved | changes]}, question, answer.answer) == question.code_context


def test_selection_and_stale_commit(monkeypatch, dossier):
    inspect = Mock(return_value=dossier)
    monkeypatch.setattr(GitHubRepoService, "inspect_repository", inspect)
    args = dict(session=Mock(), resume_id=1, structured_resume=StructuredResume(), categorized_skills=None)
    config = InterviewBlueprintConfig(github_username="demo")
    assert _resolve_repo_dossiers(config=config, **args) == []
    inspect.assert_not_called()
    config.github_repo_urls = ["demo/project"]
    config.github_commits = {"demo/project": "b"*40}
    with pytest.raises(BlueprintJobDescriptionError, match="changed"):
        _resolve_repo_dossiers(config=config, **args)


def test_picker_authorization(owned_client, monkeypatch):
    monkeypatch.setattr(github_oauth.shared, "enabled", lambda: False)
    endpoint = "/github/repositories"
    handle = github_oauth.grant(3, "test-only")
    other = github_oauth.grant(4, "another")
    request = Mock(return_value=[])
    monkeypatch.setattr(GitHubRepoService, "accessible", request)
    assert owned_client.post(endpoint, json={"connection": other}).status_code == 400
    assert owned_client.post(endpoint, json={"connection": "ghp_legacy"}).status_code == 400
    request.assert_not_called()
    assert owned_client.post(endpoint, json={"connection": handle}).status_code == 200
    request.assert_called_once_with("test-only", 1)
    github_oauth.disconnect(3, handle)
    assert owned_client.post(endpoint, json={"connection": handle}).status_code == 400
    owned_client.headers.pop("authorization")
    assert owned_client.post(endpoint, json={"connection": handle}).status_code == 401


def test_control_flow_hints_and_partial_files():
    files = {
        "search.py": "def search(items):\n    if items:\n        return search(items[1:])",
        "broken.py": "def invalid(",
        "README.md": "hello",
    }
    index = build_index(files, files, SHA, True)
    assert index["coverage"]["broken.py"] == "partial"
    assert index["coverage"]["README.md"] == "unsupported"
    assert {"possible recursion", "conditional logic"} <= set(index["symbols"][0]["topics"])


def test_authorized_paging_minimizes_returned_metadata():
    http = Mock(return_value=[dict(full_name="owner/portal", private=True,
                                   description="PRIVATE_SENTINEL", html_url="https://example.org")])
    result = GitHubRepoService(Mock(), http_get=http).accessible("test-only", 2)
    http.assert_called_once_with("/user/repos?sort=updated&per_page=20&page=2", "test-only")
    assert result[0].private and result[0].html_url == "https://github.com/owner/portal"
    assert "PRIVATE_SENTINEL" not in result[0].model_dump_json()


def test_shared_grants_encrypt_and_bind_to_account(monkeypatch):
    from cryptography.fernet import Fernet
    from unittest.mock import MagicMock
    from app.services import github_grants

    monkeypatch.setenv("REDIS_URL", "redis://unused")
    monkeypatch.setenv("TASK_QUEUE_KEY", Fernet.generate_key().decode())
    redis = MagicMock()
    monkeypatch.setattr(github_grants, "store", lambda: redis)
    handle = github_oauth.grant(22, "private-provider-credential")
    pipe = redis.pipeline.return_value.__enter__.return_value
    key, value = pipe.set.call_args.args
    assert pipe.set.call_args.kwargs["ex"] == 600
    assert b"private-provider-credential" not in value
    redis.get.side_effect = {key: value.decode()}.get
    assert github_oauth.resolve(22, handle) == "private-provider-credential"
    with pytest.raises(github_oauth.OAuthError):
        github_oauth.resolve(23, handle)
    github_oauth.disconnect(22, handle)
    redis.delete.assert_called_once_with(key)
