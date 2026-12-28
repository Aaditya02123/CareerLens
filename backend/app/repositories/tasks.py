"""Short claim transactions and attempt fencing for PostgreSQL workers."""
import time
from uuid import uuid4

from sqlalchemy import delete, func, select
from sqlalchemy.orm import aliased, object_session
from app.repositories.usage import finish_task

from app.models.task import Task
from app.models.user import User

TIMEOUT = dict(email=45, analysis=120, github=180, interview=240, roadmap=120,
               discovery=180, assessment=150, report=90, scorecard=90)
PENDING = ("queued", "retrying")


def now():
    return int(time.time())


def add(db, owner, kind, payload, *, sid=None, resume_id=None, fingerprint=None, delay=0):
    task = Task(id=uuid4().hex, owner=owner, kind=kind, state="queued", payload=payload,
                sid=sid, resume_id=resume_id, fingerprint=fingerprint,
                created=now(), due=now()+delay, attempts=0)
    db.add(task)
    return task


def owned(uid):
    return select(Task).where(Task.owner == uid, Task.kind != "email")


def get(db, uid, task_id, lock=False):
    query = owned(uid).where(Task.id == task_id)
    return db.scalar(query.with_for_update() if lock else query)


def duplicate(db, uid, fingerprint):
    db.scalar(select(User.id).where(User.id == uid).with_for_update())
    return db.scalar(owned(uid).where(Task.fingerprint == fingerprint))


def outstanding(db, uid):
    return db.scalar(select(func.count()).select_from(
        owned(uid).where(Task.finished.is_(None)).subquery()))


def finish(task, state, error=None):
    finish_task(object_session(task), task.id, state)
    task.state, task.error, task.finished = state, error, now()
    task.payload = task.fingerprint = task.sid = None


def fail(task, message, retry=True):
    if retry and task.attempts < 3:
        task.state, task.error = "retrying", message
        task.due = now() + 5 ** task.attempts
    else:
        finish(task, "failed", message)


def claim(db):
    # Lock the owner too, so simultaneous claimers cannot start two jobs for one account.
    busy = aliased(Task)
    query = (select(Task).join(User, User.id == Task.owner)
             .where(Task.state.in_(PENDING), Task.due <= now(),
                    ~select(busy.id).where(busy.owner == Task.owner, busy.state == "processing").exists())
             .order_by((Task.kind == "email").desc(), Task.due, Task.id)
             .limit(1).with_for_update(skip_locked=True))
    while task := db.scalar(query):
        # The candidate snapshot can precede another worker's commit. After acquiring
        # the owner lock, recheck with a fresh READ COMMITTED snapshot.
        if db.scalar(select(Task.id).where(Task.owner == task.owner, Task.state == "processing")):
            continue
        task.state, task.error = "processing", None
        task.attempts += 1
        task.due = now() + TIMEOUT[task.kind] + 10
        return task.id, task.attempts, TIMEOUT[task.kind]


def current(db, task_id, attempt, lock=False):
    query = select(Task).where(Task.id == task_id, Task.attempts == attempt, Task.state == "processing")
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    return db.scalar(query)


def sweep(db):
    for task in db.scalars(select(Task).where(Task.state == "processing", Task.due <= now())
                           .limit(100).with_for_update(skip_locked=True)):
        fail(task, "Worker interrupted or task time limit reached.")
    db.execute(delete(Task).where(Task.finished < now()-86400))
    for task in db.scalars(select(Task).where(Task.state.in_(PENDING), Task.due < now()-3600)
                           .limit(100).with_for_update(skip_locked=True)):
        finish(task, "failed", "Task expired before a worker could start it.")


def backlog(db):
    rows = db.execute(select(Task.state, func.count(), func.min(Task.due))
                      .where(Task.finished.is_(None)).group_by(Task.state))
    return {state: dict(count=count, overdue_seconds=max(0, now()-due)) for state, count, due in rows}
