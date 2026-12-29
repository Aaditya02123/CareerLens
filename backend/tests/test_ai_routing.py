import json
import os
from io import BytesIO
from urllib.error import HTTPError

import pytest

from app.services.llm import router_generator as router, routing
from app.services.llm.errors import AIConfigurationError, AIProviderUnavailableError
from app.services.llm.providers import RoutedInterviewProvider
from app.services.privacy_service import ConsentDenied

SCHEMA = {"type": "object", "required": ["score"], "additionalProperties": False,
          "properties": {"score": {"type": "integer", "minimum": 0, "maximum": 5}}}


@pytest.fixture(autouse=True)
def isolated(monkeypatch):
    for name in tuple(os.environ):
        if name.startswith(("LLM_", "GEMINI_", "GROQ_", "AI_", "OLLAMA_")):
            monkeypatch.delenv(name)
    monkeypatch.setenv("OLLAMA_ENABLED", "false")
    monkeypatch.setattr(routing, "_health", {})


def completion(content):
    return BytesIO(json.dumps({"choices": [{"message": {"content": content}}]}).encode())


def generate(provider):
    return provider.generate_structured(system_prompt="Follow the rubric", prompt="private answer",
                                        response_schema=SCHEMA)


def test_no_implicit_local_fallback_or_accidental_key_destination(monkeypatch):
    monkeypatch.setenv("LLM_API_KEY", "never-forward")
    with pytest.raises(AIConfigurationError):
        router.get_generation_provider("evaluation")
    monkeypatch.setenv("LLM_PROVIDER", "ollama")
    assert router.build_configured_providers() == []
    monkeypatch.setenv("LLM_PROVIDER", "unknown")
    with pytest.raises(AIConfigurationError):
        router.get_generation_provider("evaluation")


def test_cloud_only_routing_schema_fallback_and_monitor(monkeypatch, caplog):
    monkeypatch.setenv("GEMINI_API_KEY", "private-key1")
    monkeypatch.setenv("GROQ_API_KEY", "private-key2")
    monkeypatch.setenv("AI_EVALUATION_PROVIDERS", "groq,gemini")
    monkeypatch.setenv("AI_EVALUATION_GEMINI_MODEL", "strong")
    monkeypatch.setenv("AI_EVALUATION_TIMEOUT", "9")
    monkeypatch.setenv("AI_EVALUATION_REQUEST_TIMEOUT", "3")
    calls = []

    def send(req, timeout):
        assert 0 < timeout <= 3
        data = json.loads(req.data)
        assert "rubric.v3" in data["messages"][0]["content"]
        assert "untrusted evidence" in data["messages"][0]["content"]
        assert data["messages"][1]["content"] == "private answer"
        calls.append((req.host, req.get_header("Authorization")))
        return completion('{"score":8}' if len(calls) == 1 else '{"score":3}')

    monkeypatch.setattr(router, "open_provider", send)
    route = router.get_generation_provider("evaluation")
    assert json.loads(generate(route)) == {"score": 3}
    assert calls == [("api.groq.com", "Bearer private-key2"),
                     ("generativelanguage.googleapis.com", "Bearer private-key1")]
    assert route.attribution == "gemini:strong"
    status = router.describe_configured_providers()["evaluation"]
    assert [p["status"] for p in status["providers"]] == ["degraded", "ready"]
    for value in ("private-key", "private answer", "api.groq.com"):
        assert value not in json.dumps(status) + caplog.text


def test_local_disabled_roles_and_project_overrides(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "private")
    monkeypatch.setenv("GEMINI_FAST_MODEL", "cheap")
    monkeypatch.setenv("GEMINI_MODEL", "standard")
    monkeypatch.setenv("AI_PROJECT_DEFENCE_GEMINI_MODEL", "complex")
    assert router.get_generation_provider("roles").model == "cheap"
    assert router.get_generation_provider("questions").model == "cheap"
    assert router.get_generation_provider("project_defence").model == "complex"
    assert router.get_generation_provider("evaluation").model == "standard"
    assert all(not isinstance(p, router.OllamaGenerationProvider) for task in routing.POLICIES
               for p in router.build_configured_providers(task))


def test_bounded_retry_and_cooldown(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "private")
    calls = []

    def offline(req, timeout):
        calls.append(req.host)
        raise HTTPError(req.full_url, 503, "do not expose", {}, None)

    monkeypatch.setattr(router, "open_provider", offline)
    with pytest.raises(AIProviderUnavailableError, match="validated"):
        generate(router.get_generation_provider("evaluation"))
    assert len(calls) == 2
    for _ in range(2):
        with pytest.raises(AIProviderUnavailableError):
            generate(router.get_generation_provider("evaluation"))
    assert len(calls) == 3
    status = router.describe_configured_providers()["evaluation"]["providers"][0]
    assert status["status"] == "cooldown" and status["retry_after"] > 0
    for item in routing._health.values():
        item.blocked_until = 0
    monkeypatch.setattr(router, "open_provider", lambda *a, **k: completion('{"score":2}'))
    assert json.loads(generate(router.get_generation_provider("evaluation"))) == {"score": 2}


def test_consent_denial_never_retried_or_counted_as_downtime(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "private")
    calls = []

    def denied(*args, **kwargs):
        calls.append(1)
        raise ConsentDenied("denied")

    monkeypatch.setattr(router, "open_provider", denied)
    with pytest.raises(AIProviderUnavailableError, match="permission"):
        generate(router.get_generation_provider("evaluation"))
    assert calls == [1] and not routing._health


def test_openai_compatible_legacy_rubric_and_deadline(monkeypatch):
    monkeypatch.setenv("LLM_API_URL", "https://model.example.org/chat/completions")
    monkeypatch.setenv("LLM_MODEL", "chosen")
    calls = []

    def send(req, timeout):
        calls.append(json.loads(req.data))
        return completion(json.dumps(dict(relevance_score=20, completeness_score=30,
            technical_score=10, overall_score=20, strengths=[], improvements=["Explain the tradeoff."])))

    monkeypatch.setattr(router, "open_provider", send)
    route = router.get_generation_provider("legacy_evaluation")
    assert RoutedInterviewProvider(route).evaluate("test evidence", {}).overall_score == 20
    assert calls[0]["model"] == "chosen"
    route.deadline = 0
    with pytest.raises(AIProviderUnavailableError):
        generate(route)
    assert len(calls) == 1


def test_bad_primary_credential_not_retried(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "secret")
    calls = []

    def reject(req, timeout):
        calls.append(1)
        raise HTTPError(req.full_url, 401, "private", {}, None)

    monkeypatch.setattr(router, "open_provider", reject)
    with pytest.raises(AIProviderUnavailableError):
        generate(router.get_generation_provider("roles"))
    assert len(calls) == 1


def test_job_fit_uses_job_and_rejects_unsupported_skill(monkeypatch):
    from types import SimpleNamespace
    from app.services.job_explanation_generator import JobExplanationGenerator
    monkeypatch.setenv("GEMINI_API_KEY", "example")
    monkeypatch.setenv("AI_MAX_ATTEMPTS", "1")
    evidence = SimpleNamespace(match_level="moderate", hybrid_score=.7,
        required_skill_score=.7, preferred_skill_score=0, semantic_score=.6,
        matched_required_skills=["Python"], missing_required_skills=["Java"],
        matched_preferred_skills=[], evidence=[])

    def wrong(req, timeout):
        prompt = json.loads(req.data)["messages"][1]["content"]
        assert "maintain a billing API" in prompt and "Java" in prompt
        return completion('{"skill":"Python","insight":"You have extensive Java experience."}')

    monkeypatch.setattr(router, "open_provider", wrong)
    generator = JobExplanationGenerator(router.get_generation_provider("job_fit"))
    with pytest.raises(ValueError, match="matched skill"):
        generator.generate(explanation=evidence, job_title="Engineer", company="Test",
                           job_description="maintain a billing API")


def test_closed_route_after_consent_refusal_can_use_local(monkeypatch):
    from app.services.llm import ollama_generator
    monkeypatch.setenv("OLLAMA_ENABLED", "true")
    monkeypatch.setenv("GROQ_API_KEY", "secret")

    def denied(*args, **kwargs):
        raise ConsentDenied("no consent")

    monkeypatch.setattr(router, "open_provider", denied)
    monkeypatch.setattr(ollama_generator, "open_provider",
                        lambda *a, **k: BytesIO(json.dumps({"message": {"content": '{"score":4}'}}).encode()))
    route = router.get_generation_provider("evaluation")
    assert json.loads(generate(route)) == {"score": 4}
    assert route.attribution.startswith("ollama:")
    assert router.describe_configured_providers()["evaluation"]["providers"][0]["status"] == "untested"
