from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.models.jobs import Job, JobSearchCache


def cached(db, key):
    return db.get(JobSearchCache, key)


def remember(db, key, source, location, now, ids):
    values = dict(query_hash=key, source=source, location=location, fetched_at=now, job_ids=ids)
    db.execute(insert(JobSearchCache).values(**values).on_conflict_do_update(
        index_elements=["query_hash"], set_=values))


def batch(db, ids, mode):
    statement = select(Job).where(Job.id.in_(ids), Job.is_active.is_(True))
    if mode:
        statement = statement.where(Job.work_mode == mode)
    return list(db.scalars(statement))
