"""Run with python -m app.worker. Each child processes one job at a time."""
import logging
import multiprocessing
import os
import threading
import time

from cryptography.fernet import Fernet
from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from sqlalchemy.orm import Session

import app.core.init_db  # noqa: F401
from app.core import monitoring, runtime
from app.core.database import SessionLocal, engine
from app.models.auth import EmailAction, LoginSession
from app.models.github_dossier import GitHubAnalyzeRequest
from app.models.interview_blueprint import ResumeInterviewQuickStartRequest
from app.models.user import User
from app.repositories import auth_repository as auth, tasks
from app.services import email_service, privacy_service, usage
from app.services.job_ingestion.discovery import Search, discover, refresh_feed
from app.services.job_ingestion.plan import plan
from app.services.task_queue import Submission, authorize, open_data, seal

log = logging.getLogger("careerlens.worker")


def principal(db, task):
    user = db.get(User, task.owner, populate_existing=True)
    if not user or user.deactivated_at is not None:
        raise HTTPException(403)
    if task.kind != "email":
        login = db.get(LoginSession, task.sid, populate_existing=True)
        if not user.verified_at or not auth.active(login, tasks.now()) or login.user_id != task.owner:
            raise HTTPException(403)
    return user


def dispatch(db, task):
    user = principal(db, task)
    data = open_data(task.payload)
    if task.kind == "email":
        if data["purpose"] == "organization":
            from app.services.organizations import queued_notice
            return queued_notice(db, user, data)
        action = db.get(EmailAction, auth.digest(data["token"]))
        if (not action or action.user_id != user.id or action.purpose != data["purpose"]
                or action.expires <= tasks.now()):
            raise HTTPException(410)
        email_service.send_action(user.email, action.purpose, data["token"])
        return
    spec = Submission.model_validate(data)
    if spec.kind != task.kind or authorize(db, user, spec) != task.resume_id:
        raise HTTPException(403)
    rid = task.resume_id
    # These adapters reuse the same validated orchestration as the synchronous API.
    if task.kind == "interview":
        from app.api.interview_blueprints import quick_start_resume_interview
        return quick_start_resume_interview(rid, ResumeInterviewQuickStartRequest(**spec.options), db, user)
    if task.kind == "github":
        from app.api.github_integration import analyze_resume_github_repos
        return analyze_resume_github_repos(rid, GitHubAnalyzeRequest(**spec.options), db, user)
    if task.kind == "analysis":
        from app.api.resume import read_resume_analysis
        return read_resume_analysis(spec.filename, db, user)
    if task.kind == "assessment":
        from app.api.interview_evaluation_scorecard import evaluate_interview_answer
        return evaluate_interview_answer(spec.resource, spec.item, db, user)
    if task.kind == "scorecard":
        from app.services.interview_evaluation_scorecard_service import InterviewEvaluationScorecardService
        return InterviewEvaluationScorecardService(db).get_scorecard(spec.resource)
    if task.kind == "report":
        from app.services.interview_report_service import generate_interview_session_report
        return generate_interview_session_report(session_id=spec.resource, session=db)
    if task.kind == "roadmap":
        return plan(db, user.id, rid, spec.item, save=True)
    if task.kind == "discovery":
        return discover(db, rid, Search(**spec.options))
    raise HTTPException(422)


def execute(task_id, attempt, bind=engine):
    try:
        # Internal service commits release savepoints. The result and domain writes
        # become visible together only when the winning attempt commits.
        with bind.begin() as conn, Session(conn, join_transaction_mode="create_savepoint") as db:
            task = tasks.current(db, task_id, attempt)
            if not task:
                return
            mixed = task.kind in {"interview", "github", "assessment", "roadmap"}
            token = privacy_service.identity.set((task.owner, task.sid, bind, mixed))
            job_token = usage.job.set(task_id)
            try:
                value = dispatch(db, task)
                result = seal(jsonable_encoder(value)) if task.kind != "email" else None
            finally:
                usage.job.reset(job_token)
                privacy_service.identity.reset(token)
            task = tasks.current(db, task_id, attempt, lock=True)
            if not task or task.due <= tasks.now():
                raise HTTPException(409)
            principal(db, task)
            task.result = result
            tasks.finish(task, "completed")
            db.commit()
    except Exception as exc:
        code = exc.status_code if isinstance(exc, HTTPException) else 500
        monitoring.record("task_error", attempt=attempt, status=code, exception=type(exc).__name__)
        log.warning("Task %s attempt %s failed (%s)", task_id, attempt, type(exc).__name__)
        message = ("Session or permission expired. Sign in and try again." if code == 403 else
                   "Check your input and try again." if code < 500 else
                   "Processing failed. Check service availability and AI permissions before retrying.")
        with Session(bind) as db, db.begin():
            task = tasks.current(db, task_id, attempt, lock=True)
            if task:
                if isinstance(exc, usage.Limited):
                    tasks.fail(task, exc.detail, retry=False)
                else:
                    tasks.fail(task, message, retry=code >= 500 or code == 429)


def run(once=False):
    monitoring.configure()
    next_cleanup = next_pulse = next_feed = 0
    while True:
        try:
            with SessionLocal.begin() as db:
                if time.monotonic() >= next_cleanup:
                    tasks.sweep(db)
                    next_cleanup = time.monotonic() + 15
                job = tasks.claim(db)
            if job or time.monotonic() >= next_pulse:
                monitoring.heartbeat(job[2]+20 if job else 30)
                next_pulse = time.monotonic()+10
            if not job:
                if once:
                    return
                if os.getenv("ADZUNA_FEED_ROLES") and time.monotonic() >= next_feed:
                    next_feed = time.monotonic() + 1800
                    with SessionLocal() as db:
                        refresh_feed(db)
                time.sleep(1)
                continue
            task_id, attempt, seconds = job
            # Kill only this dedicated child. Its open transaction rolls back.
            watchdog = threading.Timer(seconds, os._exit, args=(124,))
            watchdog.daemon = True
            watchdog.start()
            try:
                execute(task_id, attempt)
            finally:
                watchdog.cancel()
            if once:
                return
        except Exception as exc:
            if once:
                raise
            monitoring.record("worker_error", exception=type(exc).__name__)
            log.error("Worker loop error (%s)", type(exc).__name__)
            time.sleep(3)


def main():
    runtime.validate()
    monitoring.configure()
    usage.validate_settings()
    Fernet(os.environ["TASK_QUEUE_KEY"])
    if engine.dialect.name != "postgresql":
        raise RuntimeError("The worker requires PostgreSQL.")
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--once", action="store_true", help="Process at most one due job and exit")
    if parser.parse_args().once:
        return run(once=True)
    count = max(1, min(16, int(os.getenv("TASK_WORKERS", "2"))))
    ctx = multiprocessing.get_context("spawn")
    children = []
    try:
        while True:
            children = [child for child in children if child.is_alive()]
            while len(children) < count:
                child = ctx.Process(target=run, daemon=True)
                child.start()
                children.append(child)
            time.sleep(2)
    finally:
        for child in children:
            child.terminate()
            child.join()


if __name__ == "__main__":
    main()
