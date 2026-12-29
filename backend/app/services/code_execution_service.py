"""Bounded, authenticated execution. Never run candidate programs on the application host."""
import json
import math
import os
import re
from threading import BoundedSemaphore
from time import monotonic
from urllib.parse import urlsplit

from app.models.coding import Case
from app.models.interview_execution import InterviewCodeSubmission
from app.repositories.interview_execution_repository import InterviewExecutionRepository
from app.services.usage import counted
from app.services.interview_provider import ProviderUnavailable, post_json

FILES = {"python": "main.py", "c++": "main.cpp", "java": "Main.java", "javascript": "main.js"}
slots = BoundedSemaphore(2)


def configured():
    url = urlsplit(os.getenv("PISTON_URL", ""))
    if (url.scheme != "https" or not url.hostname or url.username or url.password or url.query
            or url.fragment or url.path not in ("", "/") or len(os.getenv("PISTON_TOKEN", "")) < 32):
        return {}
    try:
        versions = json.loads(os.getenv("PISTON_VERIFIED_RUNTIMES") or "{}")
        return {key: ver for key, ver in versions.items() if key in FILES and isinstance(ver, str)
                and re.fullmatch(r"\d+\.\d+\.\d+", ver)}
    except (AttributeError, ValueError):
        return {}


def execute_cases(request, cases: list[Case], base_url, *, samples=None, scoring="weighted", version=None):
    """Only explicit samples may return diagnostics. Expected answers never leave the API."""
    if not cases or len(cases) > 10:
        raise ValueError("Invalid test count.")
    if not slots.acquire(blocking=False):
        raise ProviderUnavailable("Runner is busy. Retry shortly.")
    try:
        deadline = monotonic() + 50
        rows = []
        elapsed = earned = passed = 0
        for index, case in enumerate(cases):
            if monotonic() >= deadline:
                raise ProviderUnavailable("Suite timed out. No final score recorded.")
            body = {
                "language": request.language, "version": version or configured().get(request.language),
                "files": [{"name": FILES[request.language], "content": request.source_code}],
                "stdin": case.stdin, "run_timeout": 3000, "run_cpu_time": 2000,
                "compile_timeout": 8000, "compile_cpu_time": 6000,
                "run_memory_limit": 268435456, "compile_memory_limit": 536870912,
            }
            headers = {"Content-Type": "application/json"}
            if os.getenv("PISTON_TOKEN") and base_url.startswith("https://"):
                headers["Authorization"] = "Bearer " + os.environ["PISTON_TOKEN"]
            result = post_json(base_url.rstrip("/") + "/api/v2/execute",
                               json.dumps(body).encode(), headers, min(14, max(1, deadline-monotonic())))
            if not body["version"] or result["version"] != body["version"]:
                raise ProviderUnavailable("Runner version changed. Verify the runtime again.")
            run = result.get("run")
            stage = run or result["compile"]
            out, err = stage["stdout"], stage["stderr"]
            if (not isinstance(out, str) or not isinstance(err, str) or stage.get("status") == "XX"
                    or not (type(stage.get("code")) is int or stage.get("signal") or stage.get("status"))):
                raise ValueError
            if not run and stage.get("code") == 0:
                raise ValueError
            ms = stage.get("wall_time") or 0
            if not math.isfinite(ms) or ms < 0:
                raise ValueError
            elapsed += round(ms)
            success = bool(run and stage.get("code") == 0 and not stage.get("signal")
                           and not stage.get("status") and out.rstrip() == case.expected.rstrip())
            if success:
                earned += case.points
                passed += 1
            if index < (samples or 0):
                verdict = ("Passed" if success else "Compilation failed" if not run else
                           "Time limit" if stage.get("status") == "TO" else
                           "Execution failed" if stage.get("code") or stage.get("signal") or stage.get("status")
                           else "Wrong answer")
                rows.append(dict(verdict=verdict, stdout=out[:4096].replace(chr(0), ""),
                                 stderr=err[:4096].replace(chr(0), ""), runtime_ms=round(ms)))
        score = (100 if passed == len(cases) else 0) if scoring == "all_or_nothing" else round(
            earned * 100 / sum(c.points for c in cases), 1)
        return dict(samples=rows, passed_tests=passed, total_tests=len(cases), score=score, runtime_ms=elapsed)
    except (KeyError, AttributeError, TypeError, ValueError, OverflowError) as exc:
        raise ProviderUnavailable("Invalid execution result. No score recorded.") from exc
    finally:
        slots.release()


@counted("executions")
def evaluate(request, cases, samples, scoring, version):
    if version is None or version != configured().get(request.language):
        raise ProviderUnavailable("This isolated runtime has not been verified.")
    return execute_cases(request, cases, os.environ["PISTON_URL"], samples=samples, scoring=scoring, version=version)


@counted("executions")
def run_code(db, session, answer_id, request):
    # The legacy API can replay only the exact final program linked to this interview.
    from app.repositories.coding import linked_suite
    answer = next((a for a in session.answers if a.id == answer_id), None)
    if answer is None:
        raise LookupError("Answer not found in this session.")
    if answer.evaluation:
        raise ValueError("This answer has already been evaluated.")
    suite = linked_suite(db, session.id)
    if not suite or any(suite.result.get(k) != v for k,v in request.model_dump().items()):
        raise ValueError("No matching final submission.")
    version = configured().get(request.language)
    if not version or version != suite.result["version"]:
        raise ProviderUnavailable("Runtime unavailable.")
    cases = [Case(**case) for case in suite.statement["samples"] + suite.suite]
    db.rollback()
    summary = execute_cases(request, cases, os.environ["PISTON_URL"], version=version)
    if answer.evaluation:
        raise ValueError("This answer has already been evaluated.")
    return InterviewExecutionRepository(db).save_run(InterviewCodeSubmission(
        answer_id=answer_id, **request.model_dump(), stdout="", stderr="",
        **{k:summary[k] for k in ("runtime_ms", "passed_tests", "total_tests")}
    ))
