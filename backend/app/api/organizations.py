from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, EmailStr, Field, StrictBool, model_validator
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.organization import departments, cohorts, reviews, drives
from app.models.user import User
from app.services import organizations as service
from app.services.auth_service import throttle

router = APIRouter(tags=["Organizations"])
ID = Annotated[int, Field(gt=0, le=2147483647)]
DB = Annotated[Session, Depends(get_db)]
Actor = Annotated[User, Depends(get_current_user)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Named(Input):
    name: str = Field(min_length=1, max_length=120, pattern=r"^[^\x00-\x1f]+$")


class Registration(Named):
    kind: Literal["university", "college", "training_institute"]


class Governance(Input):
    suspended: StrictBool | None = None
    recover_member_id: ID | None = None

    @model_validator(mode="after")
    def single_action(self):
        if (self.suspended is None) == (self.recover_member_id is None):
            raise ValueError("Select one platform action.")
        return self


Academic = Annotated[str, Field(max_length=80, pattern=r"^[^\x00-\x1f]*$")]


class Cohort(Named):
    batch: Academic = ""
    semester: Academic = ""
    branch: Academic = ""
    department_id: ID


class Enrollment(Input):
    role: Literal["organization_admin", "placement_officer", "mentor", "candidate"]
    cohort_id: ID | None = None


class Invitation(Enrollment):
    email: EmailStr


class Decision(Input):
    accept: StrictBool


class Drive(Named):
    cohort_id: ID
    details: str = Field(min_length=1, max_length=4000, pattern=r"^[^\x00]+$")


class Assignment(Input):
    mentor_id: ID
    candidate_id: ID
    prompt: str = Field(min_length=1, max_length=4000, pattern=r"^[^\x00]+$")


class ResponseText(Input):
    text: str = Field(min_length=1, max_length=12000, pattern=r"^[^\x00]+$")


def workspace(request: Request, organization_id: ID, db: DB, user: Actor):
    return service.Workspace(db, user, organization_id, write=request.method != "GET")


Scope = Annotated[service.Workspace, Depends(workspace)]
BASE = "/organizations/{organization_id}"


@router.get("/organizations")
def overview(db: DB, user: Actor):
    return service.overview(db, user)


@router.post("/organizations", status_code=201)
def register(data: Registration, db: DB, user: Actor):
    return service.register(db, user, data)


@router.get("/admin/organizations")
def directory(db: DB, user: Actor, after: ID | None = None):
    return service.directory(db, user, after or 0)


@router.patch("/admin/organizations/{organization_id}", status_code=204)
def govern(organization_id: ID, data: Governance, db: DB, user: Actor):
    service.govern(db, user, organization_id, data)


@router.get(BASE)
def details(scope: Scope):
    return scope.details()


@router.get(BASE + "/audit")
def history(scope: Scope, before: ID | None = None):
    return scope.history(before)


@router.post(BASE + "/departments", status_code=201)
def department(scope: Scope, data: Named):
    return scope.create(departments, data)


@router.post(BASE + "/cohorts", status_code=201)
def cohort(scope: Scope, data: Cohort):
    return scope.create(cohorts, data)


@router.post(BASE + "/invitations", status_code=201)
def invite(organization_id: ID, data: Invitation, db: DB, user: Actor):
    throttle(db, "org-invite", str(user.id), 100)
    throttle(db, "org-recipient", f"{user.id}:{str(data.email).lower()}", 10)
    return service.Workspace(db, user, organization_id, write=True).invite(data)


@router.delete(BASE + "/invitations/{invitation_id}", status_code=204)
def cancel(scope: Scope, invitation_id: ID):
    scope.cancel(invitation_id)


@router.post(BASE + "/invitations/{invitation_id}/respond")
def respond(organization_id: ID, invitation_id: ID, data: Decision, db: DB, user: Actor):
    return service.Workspace(db, user, organization_id, write=True, inbox=True).respond(invitation_id, data.accept)


@router.patch(BASE + "/members/{member_id}")
def edit(scope: Scope, member_id: ID, data: Enrollment):
    return scope.change(member_id, data)


@router.delete(BASE + "/members/{member_id}", status_code=204)
def remove_member(scope: Scope, member_id: ID):
    scope.change(member_id)


@router.post(BASE + "/drives", status_code=201)
def drive(scope: Scope, data: Drive):
    return scope.create(drives, data)


@router.delete(BASE + "/drives/{drive_id}", status_code=204)
def remove_drive(scope: Scope, drive_id: ID):
    scope.remove(drives, drive_id)


@router.post(BASE + "/reviews", status_code=201)
def assign(scope: Scope, data: Assignment):
    return scope.create(reviews, data)


@router.post(BASE + "/reviews/{review_id}/submit")
def submit_work(scope: Scope, review_id: ID, data: ResponseText):
    return scope.respond_review(review_id, data.text, False)


@router.post(BASE + "/reviews/{review_id}/feedback")
def feedback(scope: Scope, review_id: ID, data: ResponseText):
    return scope.respond_review(review_id, data.text, True)


@router.delete(BASE + "/reviews/{review_id}", status_code=204)
def remove_review(scope: Scope, review_id: ID):
    scope.remove(reviews, review_id)
