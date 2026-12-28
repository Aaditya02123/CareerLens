import json
import os

from pydantic import BaseModel, Field, TypeAdapter

from app.services.usage import counted
from app.models.interview_execution import CodeRunRequest, InterviewCodeSubmission
from app.repositories.interview_execution_repository import InterviewExecutionRepository
from app.services.interview_provider import ProviderUnavailable, post_json


class Case(BaseModel):
    stdin: str = Field(default="", max_length=8192)
    expected: str = Field(max_length=8192)


def execute_cases(request: CodeRunRequest, cases: list[Case], base_url: str):
    passed = runtime = 0
    outputs, errors = [], []
    for case in cases:
        body = {
            "language": request.language, "version": "*",
            "files": [{"content": request.source_code}], "stdin": case.stdin,
            "run_timeout": 3000, "run_cpu_time": 2000,
            "run_memory_limit": 268435456, "compile_memory_limit": 536870912,
        }
        headers = {"Content-Type": "application/json"}
        if os.getenv("PISTON_TOKEN") and base_url.startswith("https://"):
            headers["Authorization"] = "Bearer " + os.environ["PISTON_TOKEN"]
        result = post_json(base_url.rstrip("/") + "/api/v2/execute",
                           json.dumps(body).encode(), headers, 16)
        try:
            stage = result.get("run") or result["compile"]
            stdout = stage["stdout"]
            outputs.append(stdout[:4096].replace(chr(0), ""))
            errors.append((stage["stderr"] or stage.get("status") or "")[:4096].replace(chr(0), ""))
            if result.get("run"):
                runtime += round(stage["wall_time"] or 0)
                if (stage["code"] == 0 and not stage.get("signal") and not stage.get("status")
                        and stdout.rstrip() == case.expected.rstrip()):
                    passed += 1
            elif stage["code"] == 0:
                raise ProviderUnavailable("Missing execution result.")
        except (AttributeError, KeyError, TypeError, ValueError) as exc:
            raise ProviderUnavailable("Invalid execution result.") from exc
    return dict(stdout="\n".join(outputs), stderr="\n".join(errors).strip(),
                runtime_ms=runtime, passed_tests=passed, total_tests=len(cases))


@counted("executions")
def run_code(db, session, answer_id, request):
    answer = next((a for a in session.answers if a.id == answer_id), None)
    if answer is None:
        raise LookupError("Answer not found in this session.")
    if answer.evaluation:
        raise ValueError("This answer has already been evaluated.")
    url = os.getenv("PISTON_URL")
    if not url:
        raise ProviderUnavailable("Code execution is disabled.")
    question_id = answer.question_record.blueprint_question_id
    try:
        suite = json.loads(os.getenv("INTERVIEW_CODE_TESTS", "{}")).get(str(question_id), [])
        cases = TypeAdapter(list[Case]).validate_python(suite)
    except (ValueError, AttributeError) as exc:
        raise ProviderUnavailable("Invalid test configuration.") from exc
    if not question_id or not 1 <= len(cases) <= 10:
        raise ValueError("This question needs between one and ten configured tests.")
    db.rollback()  # Release the connection while the isolated runner is busy.
    summary = execute_cases(request, cases, url)
    if answer.evaluation:
        raise ValueError("This answer has already been evaluated.")
    return InterviewExecutionRepository(db).save_run(InterviewCodeSubmission(
        answer_id=answer_id, **request.model_dump(), **summary
    ))
