"""Tenant filters belong here, including updates and deletes by nested identifier."""
from sqlalchemy import delete, insert, select, update

from app.models.organization import organizations as orgs, members, invitations, reviews, audit
from app.models.user import User
from app.repositories.auth_repository import current_time


def register(db, name, kind):
    return db.scalar(insert(orgs).values(name=name, kind=kind).returning(orgs.c.id))


def memberships(db, uid):
    return db.execute(select(orgs, members.c.role, members.c.id.label("membership_id"), members.c.cohort_id)
                      .join(members).where(members.c.user_id == uid).order_by(orgs.c.id)).mappings().all()


def inbox(db, email):
    return db.execute(select(invitations.c.id, invitations.c.role, invitations.c.organization_id,
                             invitations.c.expires, invitations.c.cohort_id, orgs.c.name)
                      .join(orgs).where(invitations.c.email == email, invitations.c.expires > current_time(),
                                        orgs.c.suspended.is_(False))).mappings().all()


def directory(db, after):
    return db.execute(select(orgs).where(orgs.c.id > after).order_by(orgs.c.id).limit(100)).mappings().all()


def account_erasure(db, user):
    # Invitations cannot be inherited by a new account with a recycled email.
    db.execute(delete(invitations).where(invitations.c.email == user.email))
    for row in memberships(db, user.id):
        scope = Tenant(db, row.id, write=True)
        member = scope.member(user.id)
        if member:
            scope.log(user.id, "account.deleted", member.id)
            scope.detach(member.id)


def personal_export(db, uid):
    ids = select(members.c.id).where(members.c.user_id == uid)
    records = db.execute(select(reviews.c.organization_id, reviews.c.prompt, reviews.c.submission,
                                reviews.c.feedback).where(reviews.c.candidate_id.in_(ids))).mappings()
    return {"memberships": [dict(row) for row in memberships(db, uid)],
            "assigned_work": [dict(row) for row in records]}


class Tenant:
    def __init__(self, db, oid, write=False):
        self.db, self.id = db, oid
        # Share locks for readers, exclusive locks for roster and permission changes.
        stmt = select(orgs).where(orgs.c.id == oid).with_for_update(read=not write)
        self.org = db.execute(stmt).mappings().first()

    def where(self, table):
        return table.c.organization_id == self.id

    def member(self, uid):
        return self.db.execute(select(members).where(self.where(members),
                               members.c.user_id == uid)).mappings().first()

    def one(self, table, key):
        return self.db.execute(select(table).where(self.where(table), table.c.id == key)).mappings().first()

    def rows(self, table, *filters):
        return self.db.execute(select(table).where(self.where(table), *filters)
                               .order_by(table.c.id)).mappings().all()

    def roster(self, *filters):
        return self.db.execute(select(members.c.id, members.c.role, members.c.cohort_id, User.name)
                               .join(User).where(self.where(members), *filters)
                               .order_by(members.c.id)).mappings().all()

    def existing_email(self, email):
        return self.db.scalar(select(members.c.id).join(User).where(self.where(members), User.email == email))

    def add(self, table, **values):
        return self.db.scalar(insert(table).values(organization_id=self.id, **values).returning(table.c.id))

    def change(self, table, key, **values):
        self.db.execute(update(table).where(self.where(table), table.c.id == key).values(**values))

    def suspend(self, value):
        self.db.execute(update(orgs).where(orgs.c.id == self.id).values(suspended=value))

    def remove(self, table, *filters):
        self.db.execute(delete(table).where(self.where(table), *filters))

    def detach(self, mid):
        self.remove(invitations, invitations.c.inviter_id == mid)
        self.remove(reviews, (reviews.c.mentor_id == mid) | (reviews.c.candidate_id == mid))
        self.remove(members, members.c.id == mid)

    def log(self, actor, event, target):
        self.add(audit, actor=actor, event=event, target=target, at=current_time())

    def history(self, before):
        return self.db.execute(select(audit.c.id, audit.c.event, audit.c.target, audit.c.at,
                                      audit.c.actor).where(self.where(audit), audit.c.id < before if before else True)
                               .order_by(audit.c.id.desc()).limit(100)).mappings().all()
