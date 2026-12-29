from sqlalchemy import insert, select, update
from app.models.coding import versions as v, work as w
from app.repositories.auth_repository import current_time


def linked_suite(db, session_id):
    return db.execute(select(v.c.statement, v.c.suite, w.c.result).join(w, v.c.id == w.c.version_id)
                      .where(w.c.interview_id == session_id)).mappings().first()


class Bank:
    def __init__(self, db, oid):
        self.db, self.oid = db, oid

    def all(self, table, *conditions):
        return self.db.execute(select(table).where(table.c.organization_id == self.oid, *conditions)
                               .order_by(table.c.id.desc())).mappings().all()

    def one(self, table, *conditions, lock=False):
        stmt = select(table).where(table.c.organization_id == self.oid, *conditions)
        return self.db.execute(stmt.with_for_update() if lock else stmt).mappings().first()

    def add(self, table, **values):
        return self.db.scalar(insert(table).values(organization_id=self.oid, **values).returning(table.c.id))

    def change(self, table, key, **values):
        self.db.execute(update(table).where(table.c.id == key, table.c.organization_id == self.oid).values(**values))

    def assign(self, version, targets):
        existing = {row.user_id for row in self.all(w, w.c.version_id == version)}
        rows = [dict(organization_id=self.oid, user_id=m.user_id, member_id=m.id,
                     version_id=version, assigned=current_time()) for m in targets if m.user_id not in existing]
        if rows:
            self.db.execute(insert(w), rows)
        return len(rows)
