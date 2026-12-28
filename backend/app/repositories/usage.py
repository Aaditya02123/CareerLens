"""PostgreSQL serializes admission for a single account, never for the whole pool."""
import time
from contextlib import contextmanager
from functools import lru_cache
from uuid import uuid4

from sqlalchemy import create_engine, func, select, text, update
from sqlalchemy.orm import Session

from app.core.database import engine
from app.models.resume import Resume
from app.models.usage import Entitlement, Usage
from app.models.user import User


@lru_cache(maxsize=1)
def ledger_engine():
    # Domain requests can already be holding a connection while waiting on a provider.
    return create_engine(engine.url, pool_size=3, max_overflow=2, pool_pre_ping=True,
                         hide_parameters=True)


@contextmanager
def transaction(bind):
    if bind is engine and engine.dialect.name == "postgresql":
        bind = ledger_engine()
    with Session(bind, join_transaction_mode="create_savepoint", expire_on_commit=False) as db, db.begin():
        yield db


def lock(db, uid):
    if db.get_bind().dialect.name == "postgresql":
        # Follow the upload/queue lock order. Inserting a ledger FK after an
        # advisory lock could deadlock with an enqueue already holding the owner.
        db.scalar(select(User.id).where(User.id == uid).with_for_update(read=True, key_share=True))
        db.execute(text("SELECT pg_advisory_xact_lock(72131, :uid)"), {"uid": uid})
    return db.get(Entitlement, uid, populate_existing=True)


def entitlement(db, uid):
    account = lock(db, uid)
    if not account:
        account = Entitlement(user_id=uid, plan="free", minute=0, requests=0)
        db.add(account)
        db.flush()
    return account


def expire(db, uid, now):
    db.execute(update(Usage).where(Usage.user_id == uid, Usage.status == "reserved",
               Usage.task_id.is_(None), Usage.created < now-1800).values(status="expired"))


def totals(db, uid, period):
    query = (select(Usage.metric, Usage.status, func.sum(Usage.units))
             .where(Usage.user_id == uid, Usage.period == period,
                    ((Usage.status == "reserved") & (Usage.task_id.is_not(None) | (Usage.created >= int(time.time())-1800))) |
                    (Usage.status == "completed") | ((Usage.metric == "tokens") &
                    (Usage.status == "failed") & (Usage.input_tokens.is_not(None) | Usage.output_tokens.is_not(None))))
             .group_by(Usage.metric, Usage.status))
    results = {}
    for key, status, amount in db.execute(query):
        pair = key, "completed" if status == "failed" else status
        results[pair] = results.get(pair, 0) + int(amount)
    return results


def held(db, task_id, metric, operation):
    return db.scalar(select(Usage).where(Usage.task_id == task_id, Usage.metric == metric,
                                        Usage.operation == operation, Usage.status == "reserved"))


def reserve(db, uid, period, now, metric, units, **extra):
    item = Usage(id=uuid4().hex, user_id=uid, period=period, created=now, metric=metric,
                 status="reserved", units=units, **extra)
    db.add(item)
    db.flush()
    return item


def finish_task(db, task_id, state):
    values = {"status": state}
    if state != "completed":
        values["cost_micros"] = None
    db.execute(update(Usage).where(Usage.task_id == task_id, Usage.status == "reserved").values(**values))


def storage(db, uid):
    amount, missing = db.execute(select(func.sum(Resume.size_bytes),
        func.count().filter(Resume.size_bytes.is_(None))).where(Resume.user_id == uid)).one()
    return int(amount or 0), missing


def unsized(db, uid):
    return db.scalars(select(Resume).where(Resume.user_id == uid, Resume.size_bytes.is_(None)))


def accounts(db, period, after, size, uid=None):
    summary = (select(Usage.user_id, func.count().filter(Usage.status == "failed").label("failed"),
               func.sum(Usage.cost_micros).filter(Usage.status != "reserved").label("cost"),
               func.count().filter(Usage.metric == "tokens", Usage.status != "denied").label("calls"))
               .where(Usage.period == period).group_by(Usage.user_id).subquery())
    files = (select(Resume.user_id, func.sum(Resume.size_bytes).label("size"),
             func.count().filter(Resume.size_bytes.is_(None)).label("missing"))
             .group_by(Resume.user_id).subquery())
    query = (select(User.id, Entitlement.plan, summary.c.failed, summary.c.cost, summary.c.calls,
                    files.c.size, files.c.missing)
             .outerjoin(Entitlement, Entitlement.user_id == User.id)
             .outerjoin(summary, summary.c.user_id == User.id)
             .outerjoin(files, files.c.user_id == User.id)
             .where(User.id > after).order_by(User.id).limit(size))
    return db.execute(query.where(User.id == uid) if uid else query)


def breakdown(db, period, uid=None):
    query = (select(Usage.metric, Usage.provider, Usage.model, Usage.operation, Usage.status,
                    func.count().label("events"), func.sum(Usage.units).label("units"),
                    func.sum(Usage.input_tokens).label("input_tokens"),
                    func.sum(Usage.output_tokens).label("output_tokens"),
                    func.sum(Usage.cost_micros).filter(Usage.status != "reserved").label("cost_micros"),
                    func.count().filter(Usage.cost_micros.is_(None)).label("unpriced"))
             .where(Usage.period == period)
             .group_by(Usage.metric, Usage.provider, Usage.model, Usage.operation, Usage.status)
             .order_by(Usage.metric, Usage.provider, Usage.model, Usage.operation, Usage.status))
    return [dict(row) for row in db.execute(query.where(Usage.user_id == uid) if uid else query).mappings()]
