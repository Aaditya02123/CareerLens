import json
import pytest
from app.services import code_execution_service as runner
from app.models.coding import Attempt, Case

@pytest.mark.parametrize("language", list(runner.FILES))
def test_limits_and_hidden_diagnostics(monkeypatch, language):
    def send(url, data, headers, timeout):
        payload = json.loads(data)
        assert payload["version"] == "1.2.3"
        assert payload["files"][0]["name"] == runner.FILES[language]
        assert payload["compile_memory_limit"] == 536870912
        assert payload["run_timeout"] == 3000
        assert payload["run_memory_limit"] == 268435456
        assert "expected" not in payload
        return {"version":"1.2.3", "run":dict(stdout=payload["stdin"], stderr="private", code=0)}
    monkeypatch.setattr(runner, "post_json", send)
    request = Attempt(source_code="source", language=language, action="submit")
    result = runner.execute_cases(request, [Case(stdin="hidden", expected="hidden")],
                                  "https://runner.invalid", samples=0, version="1.2.3")
    assert "hidden" not in str(result) and "private" not in str(result)
    assert result["score"] == 100


def test_fail_closed(monkeypatch):
    monkeypatch.delenv("PISTON_URL", raising=False)
    request = Attempt(source_code="solution", language="python", action="submit")
    cases = [Case(expected="1")]
    with pytest.raises(runner.ProviderUnavailable):
        runner.evaluate(request, cases, 1, "weighted", "1.2.3")
    for response in ({}, {"version":"1.2.4"}, {"version":"1.2.3","run":{"status":"XX","stdout":"","stderr":""}}):
        monkeypatch.setattr(runner, "post_json", lambda *_: response)
        with pytest.raises(runner.ProviderUnavailable):
            runner.execute_cases(request, cases, "https://runner.invalid", version="1.2.3")


def test_interview_rejects_generic_questions(monkeypatch):
    from fastapi import HTTPException
    from unittest.mock import Mock
    from app.services import coding_interview

    provider = Mock()
    provider.generate_structured.return_value = '{"question": "Can you explain why?"}'
    monkeypatch.setattr(coding_interview, "get_generation_provider", lambda _: provider)
    with pytest.raises(HTTPException) as error:
        coding_interview.generate(dict(description="Echo", constraints="One line"),
            dict(language="python", source_code="print(input())", passed_tests=1,
                 total_tests=2, samples=[{"verdict":"Passed"}]))
    assert error.value.status_code == 503 and provider.generate_structured.call_count == 2
