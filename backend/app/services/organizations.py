"""Organization policy. Never accept an actor, role claim or personal resource ID from the client."""
from app.core.security import is_platform_admin as platform
from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError

from app.models.placement import mentoring
from app.models.organization import members, departments, cohorts, reviews, invitations, drives
from app.repositories import organizations as repo, tasks
from app.repositories.auth_repository import current_time
from app.services import auth_service, email_service, task_queue

ADMIN, OFFICER, MENTOR, STUDENT = "organization_admin", "placement_officer", "mentor", "candidate"


def require(condition, code=403, message="Permission denied."):
    if not condition:
        raise HTTPException(code, message)


def found(value):
    require(value, 404, "Organization or record not found.")
    return value


def commit(db):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Record conflicts with an existing entry.") from None


def overview(db, user):
    return dict(memberships=repo.memberships(db, user.id), invitations=repo.inbox(db, user.email),
                platform_admin=platform(user.id))


def register(db, user, data):
    auth_service.throttle(db, "org-create", str(user.id), 5)
    oid = repo.register(db, data.name, data.kind)
    scope = repo.Tenant(db, oid, write=True)
    scope.add(members, user_id=user.id, role=ADMIN)
    scope.log(user.id, "organization.registered", oid)
    commit(db)
    return {"id": oid}


def directory(db, user, after):
    require(platform(user.id))
    return repo.directory(db, after)


def govern(db, user, oid, data):
    require(platform(user.id))
    scope = repo.Tenant(db, oid, write=True)
    found(scope.org)
    if data.recover_member_id:
        require(not scope.rows(members, members.c.role == ADMIN), 409, "An administrator already exists.")
        member = found(scope.one(members, data.recover_member_id))
        require(member.role == OFFICER, 409, "Recovery requires a placement officer.")
        scope.change(members, member.id, role=ADMIN)
        scope.log(user.id, "platform.admin_recovered", member.id)
    else:
        scope.suspend(data.suspended)
        scope.log(user.id, "platform.suspended" if data.suspended else "platform.restored", oid)
    commit(db)


def notify(invite):
    # The inbox checks the verified mailbox on every action. No bearer credential in email.
    email_service.deliver(invite.email, "CareerLens organization invitation",
                          "You have a new organization invitation. Sign in or register with this email "
                          "and review it under Account > Organizations within seven days. "
                          "Confirm the institution independently before accepting.\n\n"
                          + email_service.frontend_origin() + "/account")


def queued_notice(db, user, data):
    scope = repo.Tenant(db, data["organization_id"])
    invitation = scope.one(invitations, data["invitation_id"])
    member = scope.member(user.id)
    if (not invitation or not member or member.id != invitation.inviter_id
            or scope.org.suspended or invitation.expires <= current_time()):
        return
    notify(invitation)


class Workspace:
    def __init__(self, db, user, oid, *, write=False, inbox=False):
        self.db, self.user = db, user
        self.scope = repo.Tenant(db, oid, write)
        self.me = self.scope.member(user.id)
        found(self.scope.org and (inbox or self.me))
        if not inbox:
            require(not self.scope.org.suspended, 403, "Organization suspended.")

    def allow(self, *roles):
        require(self.me and self.me.role in roles)

    def item(self, table, key):
        return found(self.scope.one(table, key))

    def finish(self, event, target):
        self.scope.log(self.user.id, event, target)
        commit(self.db)
        return {"id": target}

    def details(self):
        s, me = self.scope, self.me
        result = dict(organization=s.org, role=me.role, membership_id=me.id, cohort_id=me.cohort_id,
                      departments=s.rows(departments), cohorts=s.rows(cohorts))
        if me.role in (ADMIN, OFFICER):
            filters = [] if me.role == ADMIN else [members.c.role.in_([STUDENT, MENTOR])]
            result.update(members=s.roster(*filters), drives=s.rows(drives),
                          invitations=s.rows(invitations, invitations.c.expires > current_time(),
                                             *([] if me.role == ADMIN else [invitations.c.inviter_id == me.id])))
        if me.role == STUDENT:
            result.update(share_progress=me.share_progress, support_requested=me.support_requested)
            result["drives"] = s.rows(drives, drives.c.cohort_id == me.cohort_id)
        if me.role in (MENTOR, STUDENT):
            field = reviews.c.mentor_id if me.role == MENTOR else reviews.c.candidate_id
            result["reviews"] = s.rows(reviews, field == me.id)
            if me.role == MENTOR:
                ids = [r.candidate_id for r in result["reviews"]]
                result["members"] = s.roster(members.c.id.in_(ids))
        elif me.role in (ADMIN, OFFICER):
            result["assignments"] = [dict(id=r.id, candidate_id=r.candidate_id, mentor_id=r.mentor_id,
                                          prompt=r.prompt, submitted=bool(r.submission), reviewed=bool(r.feedback))
                                     for r in s.rows(reviews)]
        return result

    def history(self, before):
        self.allow(ADMIN)
        return self.scope.history(before)

    def create(self, table, data):
        if table is departments or table is cohorts:
            self.allow(ADMIN)
            if table is cohorts:
                self.item(departments, data.department_id)
        else:
            self.allow(ADMIN, OFFICER)
            if table is drives:
                self.item(cohorts, data.cohort_id)
            elif table is reviews:
                require(self.item(members, data.mentor_id).role == MENTOR and
                        self.item(members, data.candidate_id).role == STUDENT, 422, "Invalid assignment roles.")
            else:
                raise ValueError("Unknown organization resource")
        try:
            key = self.scope.add(table, **data.model_dump())
        except IntegrityError:
            self.db.rollback()
            raise HTTPException(409, "Duplicate or invalid organization record.") from None
        return self.finish(table.name + ".created", key)

    def enrollment(self, data):
        self.allow(ADMIN, OFFICER)
        if self.me.role == OFFICER:
            require(data.role == STUDENT)
        if data.cohort_id:
            require(data.role == STUDENT, 422, "Only candidates can enroll in a cohort.")
            self.item(cohorts, data.cohort_id)

    def invite(self, data):
        self.enrollment(data)
        email = str(data.email).lower()
        require(not self.scope.existing_email(email), 409, "Already enrolled.")
        self.scope.remove(invitations, invitations.c.expires <= current_time())
        require(not self.scope.rows(invitations, invitations.c.email == email), 409, "Invitation already pending.")
        key = self.scope.add(invitations, inviter_id=self.me.id, role=data.role, email=email,
                             cohort_id=data.cohort_id, expires=current_time()+7*86400)
        invitation = self.item(invitations, key)
        if task_queue.enabled():
            tasks.add(self.db, self.user.id, "email", task_queue.seal(dict(
                purpose="organization", organization_id=self.scope.id, invitation_id=key)))
            return dict(self.finish("invitation.created." + data.role, key), delivery="queued")
        result = self.finish("invitation.created." + data.role, key)
        try:
            notify(invitation)
        except (email_service.DeliveryError, ValueError):
            return dict(result, delivery="inbox_only")
        return dict(result, delivery="sent")

    def respond(self, key, accept):
        invitation = self.item(invitations, key)
        found(invitation.email == self.user.email and invitation.expires > current_time())
        require(not self.scope.org.suspended)
        if accept:
            require(not self.me, 409, "Already enrolled.")
            mid = self.scope.add(members, user_id=self.user.id, role=invitation.role,
                                 cohort_id=invitation.cohort_id)
            self.scope.log(self.user.id, "member.joined." + invitation.role, mid)
        self.scope.remove(invitations, invitations.c.id == key)
        return self.finish("invitation.accepted" if accept else "invitation.declined", key)

    def cancel(self, key):
        self.allow(ADMIN, OFFICER)
        invite = self.item(invitations, key)
        require(self.me.role == ADMIN or invite.inviter_id == self.me.id)
        self.scope.remove(invitations, invitations.c.id == key)
        self.finish("invitation.revoked", key)

    def change(self, mid, data=None):
        member = self.item(members, mid)
        if data:
            self.enrollment(data)
            require(self.me.role == ADMIN or member.role == STUDENT)
        elif self.me.id != mid:
            self.allow(ADMIN)
        if member.role == ADMIN and (not data or data.role != ADMIN):
            require(self.scope.rows(members, members.c.role == ADMIN, members.c.id != mid),
                    409, "Appoint another administrator first.")
        if not data:
            self.scope.detach(mid)
            return self.finish("member.left" if self.me.id == mid else "member.removed", mid)
        if member.role != data.role:
            self.scope.remove(mentoring, (mentoring.c.mentor_id == mid) | (mentoring.c.candidate_id == mid))
            self.scope.change(members, mid, share_progress=False, support_requested=False)
            self.scope.remove(invitations, invitations.c.inviter_id == mid)
            require(not self.scope.rows(reviews, (reviews.c.mentor_id == mid) | (reviews.c.candidate_id == mid)),
                    409, "Remove existing review assignments before changing roles.")
        self.scope.change(members, mid, **data.model_dump())
        suffix = f".cohort.{data.cohort_id}" if data.cohort_id else ""
        return self.finish("member.updated." + data.role + suffix, mid)

    def respond_review(self, key, text, feedback):
        self.allow(MENTOR if feedback else STUDENT)
        row = self.item(reviews, key)
        found((row.mentor_id if feedback else row.candidate_id) == self.me.id)
        if feedback:
            require(row.submission and not row.feedback, 409, "No submission awaiting feedback.")
            self.scope.change(reviews, key, feedback=text)
        else:
            require(not row.submission, 409, "Already submitted.")
            self.scope.change(reviews, key, submission=text)
        return self.finish("review.feedback" if feedback else "review.submitted", key)

    def remove(self, table, key):
        self.allow(ADMIN, OFFICER)
        self.item(table, key)
        self.scope.remove(table, table.c.id == key)
        self.finish(table.name + ".removed", key)
