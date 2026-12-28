from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.repositories import tasks
from app.services.task_queue import Submission, describe, enqueue

router = APIRouter(prefix="/tasks", tags=["Background processing"])


@router.post("", status_code=202)
def submit(spec: Submission, request: Request, db: Session = Depends(get_db), user=Depends(get_current_user)):
    data = describe(enqueue(db, user, request.state.session_id, spec))
    db.commit()
    return data


class Batch(BaseModel):
    session_id: int = Field(gt=0, le=2147483647)
    answer_ids: list[int] = Field(min_length=1, max_length=30)


@router.post("/assessments", status_code=202)
def assess(batch: Batch, request: Request, db: Session = Depends(get_db), user=Depends(get_current_user)):
    data = []
    for answer in dict.fromkeys(batch.answer_ids):
        if not 1 <= answer <= 2147483647:
            raise HTTPException(422, "Invalid answer.")
        spec = Submission(kind="assessment", resource=batch.session_id, item=answer)
        data.append(describe(enqueue(db, user, request.state.session_id, spec)))
    db.commit()
    return data


@router.get("")
def recent(response: Response, db: Session = Depends(get_db), user=Depends(get_current_user)):
    response.headers["Cache-Control"] = "no-store"
    query = tasks.owned(user.id).order_by(tasks.Task.finished.is_(None).desc(), tasks.Task.created.desc())
    return [describe(task) for task in db.scalars(query.limit(50))]


@router.get("/{task_id}")
def read(task_id: str, response: Response, db: Session = Depends(get_db), user=Depends(get_current_user)):
    response.headers["Cache-Control"] = "no-store"
    task = tasks.get(db, user.id, task_id)
    if not task:
        raise HTTPException(404, "Task not found.")
    return describe(task, result=True)


@router.delete("/{task_id}")
def cancel(task_id: str, db: Session = Depends(get_db), user=Depends(get_current_user)):
    task = tasks.get(db, user.id, task_id, lock=True)
    if not task:
        raise HTTPException(404, "Task not found.")
    if task.state not in tasks.PENDING:
        raise HTTPException(409, "Only pending tasks can be cancelled.")
    tasks.finish(task, "cancelled")
    data = describe(task)
    db.commit()
    return data
