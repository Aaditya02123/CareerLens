from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.user import User
from app.repositories import usage as repo
from app.services import usage


def administrator(user=Depends(get_current_user)):
    if not usage.admin(user.id):
        raise HTTPException(403, "Usage administrator permission required.")


router = APIRouter(tags=["Usage"])


@router.get("/me/usage")
def personal_usage(db: Session = Depends(get_db), user=Depends(get_current_user)):
    return usage.summary(db, user.id)


@router.get("/admin/usage", dependencies=[Depends(administrator)])
def dashboard(after: int = Query(0, ge=0, le=2147483647),
              user_id: int | None = Query(None, gt=0, le=2147483647),
              month: str | None = Query(None, pattern=r"^[0-9]{4}-(0[1-9]|1[0-2])$"),
              db: Session = Depends(get_db)):
    period = month or usage.period()
    rows = list(repo.accounts(db, period, after, 26, user_id))
    users = [dict(id=r.id, plan=r.plan or "free", failed=r.failed or 0, cost_micros=r.cost,
                  calls=r.calls or 0, storage_bytes=r.size or 0, missing_sizes=r.missing or 0)
             for r in rows[:25]]
    return dict(period=period, users=users, plans=usage.plans(),
                next_after=users[-1]["id"] if len(rows) > 25 else None,
                breakdown=repo.breakdown(db, period, user_id))


class Assignment(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan: str = Field(min_length=1, max_length=40)


@router.put("/admin/usage/{user_id}", dependencies=[Depends(administrator)])
def assign(user_id: int, body: Assignment, db: Session = Depends(get_db)):
    if body.plan not in usage.plans():
        raise HTTPException(422, "Unknown usage plan.")
    if not 0 < user_id <= 2147483647 or not db.get(User, user_id):
        raise HTTPException(404, "Account not found.")
    repo.entitlement(db, user_id).plan = body.plan
    db.commit()
    return {"id": user_id, "plan": body.plan}


@router.get("/admin/operations", dependencies=[Depends(administrator)])
def operations(db: Session = Depends(get_db)):
    from app.core.monitoring import snapshot
    from app.repositories.tasks import backlog
    return {**snapshot(), "queue": backlog(db)}
