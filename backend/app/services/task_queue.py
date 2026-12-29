"""Validated, session-bound queue submissions. Only the worker decrypts job inputs."""
import hashlib
import json
import os
from typing import Literal

from cryptography.fernet import Fernet
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.core.security import (
    require_owned_execution_session, require_owned_legacy_session,
    require_owned_resume, require_owned_resume_filename,
)
from app.models.github_dossier import GitHubAnalyzeRequest
from app.models.interview_blueprint import InterviewBlueprint, ResumeInterviewQuickStartRequest
from app.models.interview_execution import InterviewSessionAnswer
from app.repositories import tasks
from app.services import github_oauth
from app.services.job_ingestion.discovery import Search


class Submission(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["analysis", "github", "interview", "roadmap", "assessment", "discovery", "report", "scorecard"]
    resource: int = Field(gt=0, le=2147483647, default=1)
    filename: str | None = Field(default=None, max_length=255)
    item: int | None = Field(default=None, gt=0, le=2147483647)
    options: dict = Field(default_factory=dict)
    delay: int = Field(default=0, ge=0, le=86400)


def enabled():
    return bool(os.getenv("TASK_QUEUE_KEY"))


def seal(data):
    return Fernet(os.environ["TASK_QUEUE_KEY"]).encrypt(
        json.dumps(data, allow_nan=False).encode()).decode()


def open_data(value):
    return json.loads(Fernet(os.environ["TASK_QUEUE_KEY"]).decrypt(value.encode()))


def authorize(db, user, spec):
    rid = spec.resource
    if spec.kind == "analysis":
        if not spec.filename:
            raise HTTPException(422, "Choose a resume.")
        return require_owned_resume_filename(spec.filename, user, db).id
    if "resource" not in spec.model_fields_set:
        raise HTTPException(422, "Choose a resource.")
    if spec.kind in {"assessment", "scorecard"}:
        session = require_owned_execution_session(rid, user, db)
        if spec.kind == "scorecard":
            return db.get(InterviewBlueprint, session.blueprint_id).resume_id
        answer = db.get(InterviewSessionAnswer, spec.item) if spec.item else None
        if not answer or answer.session_id != rid:
            raise HTTPException(404, "Answer not found.")
        return db.get(InterviewBlueprint, session.blueprint_id).resume_id
    if spec.kind == "report":
        rid = require_owned_legacy_session(rid, user, db).resume_id
    return require_owned_resume(rid, user, db).id


def enqueue(db, user, sid, spec):
    if not enabled():
        raise HTTPException(503, "Background processing is not configured.")
    rid = authorize(db, user, spec)
    if (spec.delay and spec.kind != "discovery" or
            (spec.kind in {"assessment", "roadmap"}) != (spec.item is not None) or
            (spec.kind == "analysis") != (spec.filename is not None)):
        raise HTTPException(422, "Invalid task parameters.")
    schema = {"interview": ResumeInterviewQuickStartRequest, "github": GitHubAnalyzeRequest,
              "discovery": Search}.get(spec.kind)
    if len(json.dumps(spec.options)) > 16384 or (spec.options and not schema):
        raise HTTPException(422, "Invalid task options.")
    if schema:
        try:
            parsed = schema.model_validate(spec.options)
        except ValidationError:
            raise HTTPException(422, "Check the task settings.") from None
        spec.options = parsed.model_dump(mode="json")
        if getattr(parsed, "github_token", None):
            if not github_oauth.shared.enabled():
                raise HTTPException(503, "Authenticated GitHub tasks require shared connection storage.")
            token = github_oauth.resolve(user.id, parsed.github_token)
            spec.options["github_token"] = (parsed.github_token if parsed.github_token.startswith("oauth:")
                                            else github_oauth.grant(user.id,token))
    payload = spec.model_dump()
    digest = hashlib.sha256(json.dumps([sid, payload], sort_keys=True).encode()).hexdigest()
    existing = tasks.duplicate(db, user.id, digest)
    if existing:
        return existing
    if tasks.outstanding(db, user.id) >= 30:
        raise HTTPException(429, "Wait for pending tasks to finish.")
    task = tasks.add(db, user.id, spec.kind, seal(payload), sid=sid, resume_id=rid,
                     fingerprint=digest, delay=spec.delay)
    db.flush()
    from app.services.usage import TASK_METRICS, reserve
    if spec.kind in TASK_METRICS:
        reserve(db, user.id, TASK_METRICS[spec.kind], task_id=task.id)
    return task


def describe(task, result=False):
    info = dict(id=task.id, kind=task.kind, state=task.state, attempts=task.attempts,
                created=task.created, due=task.due, finished=task.finished, error=task.error)
    if result and task.result:
        info["result"] = open_data(task.result)
    return info
