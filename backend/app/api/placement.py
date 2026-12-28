from typing import Literal

from fastapi import APIRouter, Depends, Response
from pydantic import Field, StrictBool

from app.api.organizations import BASE, Scope, ID, Input, Actor, DB
from app.services import placement, enrollment_import, organizations
from app.services.auth_service import throttle

router = APIRouter(prefix=BASE, tags=["Placement"])


class Filters(Input):
    search: str = Field("", max_length=120)
    department_id: ID | None = None
    cohort_id: ID | None = None
    batch: str = Field("", max_length=80)
    semester: str = Field("", max_length=80)
    branch: str = Field("", max_length=80)
    support: bool = False
    sort: Literal["name","progress","submitted","interviews","id"] = "name"
    desc: bool = False
    page: int = Field(1, ge=1, le=1000000)
    size: int = Field(20, ge=1, le=100)


class Advisor(Input):
    mentor_id: ID | None


class Sharing(Input):
    share_progress: StrictBool | None = None
    support_requested: StrictBool | None = None


class Import(Input):
    csv_text: str = Field(min_length=1, max_length=250000)
    confirmation: str | None = Field(None, max_length=2000)


@router.get("/students")
def students(scope: Scope, filters: Filters = Depends()):
    return placement.dashboard(scope, filters)


@router.get("/students.csv")
def report(scope: Scope, filters: Filters = Depends()):
    content = placement.dashboard(scope, filters, report=True)
    scope.finish("students.exported", scope.scope.id)
    return Response(content, media_type="text/csv", headers={"Content-Disposition":"attachment; filename=students.csv"})


@router.get("/students/{member_id}")
def profile(scope: Scope, member_id: ID):
    return placement.records(scope, member_id)[0]


@router.put("/students/{member_id}/mentor")
def assign(scope: Scope, member_id: ID, data: Advisor):
    return placement.assign(scope, member_id, data.mentor_id)


@router.patch("/progress-sharing")
def sharing(scope: Scope, data: Sharing):
    return placement.preferences(scope, data)


@router.post("/student-import")
def review_import(organization_id: ID, db: DB, user: Actor, data: Import):
    throttle(db, "csv-confirm" if data.confirmation else "csv-preview", str(user.id), 5 if data.confirmation else 30)
    return enrollment_import.preview(organizations.Workspace(db, user, organization_id, write=True), data)
