from sqlalchemy import select, func
from app.repositories.job_repository import current_listing
from sqlalchemy.dialects.postgresql import insert

from app.models.jobs import Job, JobSearchCache


def claim_feed(db):
    return db.scalar(select(func.pg_try_advisory_xact_lock(132601)))


def cached(db, key):
    return db.get(JobSearchCache, key)


def remember(db, key, source, location, now, ids):
    values = dict(query_hash=key, source=source, location=location, fetched_at=now, job_ids=ids)
    db.execute(insert(JobSearchCache).values(**values).on_conflict_do_update(
        index_elements=["query_hash"], set_=values))


def batch(db, ids, mode):
    statement = select(Job).where(Job.id.in_(ids), current_listing())
    if mode:
        statement = statement.where(Job.work_mode == mode)
    return list(db.scalars(statement))
