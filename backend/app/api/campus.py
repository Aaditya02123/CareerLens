from typing import Annotated, Literal
from fastapi import APIRouter, Form, UploadFile
from pydantic import Field, StrictInt, StrictBool, model_validator

from app.api.organizations import BASE, ID, Input, Scope
from app.services import campus

router = APIRouter(prefix=BASE+"/campaigns", tags=["Company drives"])
Text = Annotated[str, Field(min_length=1, max_length=30000, pattern=r"^[^\x00]+$")]
Label = Annotated[str, Field(min_length=1, max_length=130, pattern=r"^[^\x00-\x1f]+$")]


class Question(Input):
    prompt: Text
    options: list[Label] = Field(min_length=2, max_length=6)
    correct: StrictInt = Field(ge=0)

    @model_validator(mode="after")
    def valid_key(self):
        if self.correct >= len(self.options) or len(set(self.options)) != len(self.options):
            raise ValueError("Check choices and key.")
        return self


class Approved(Input):
    company: Label
    description: Text
    eligibility: Text
    framework: Text
    roles: list[Label] = Field(min_length=1, max_length=10)
    topics: list[Label] = Field(min_length=1, max_length=60)
    skills: list[Label] = Field(min_length=1, max_length=60)
    cohort_ids: list[ID] = Field(min_length=1, max_length=250)
    deadline: StrictInt = Field(gt=0, le=4102444800)
    attempts: StrictInt = Field(ge=1, le=20)
    questions: list[Question] = Field(min_length=1, max_length=30)
    approved: Literal[True]

    @model_validator(mode="after")
    def unique(self):
        if len(set(self.cohort_ids)) != len(self.cohort_ids) or len(set(s.casefold() for s in self.skills)) != len(self.skills):
            raise ValueError("Remove duplicate cohorts or skills.")
        return self


class Complete(Input):
    action: Literal["complete"]
    skill: Label
    done: StrictBool


class Submit(Input):
    action: Literal["submit"]
    answers: list[StrictInt] = Field(min_length=1, max_length=30)
    attempt: StrictInt = Field(ge=1, le=20)


class Close(Input):
    action: Literal["close"]


class Outcome(Input):
    action: Literal["outcome"]
    member_id: ID
    outcome: Literal["shortlisted","selected","not_selected","withdrawn","pending"]
    source: Label


@router.post("/analyze")
def analyze_campaign(scope: Scope, text: str = Form("", max_length=30000), jd: UploadFile | None = None,
                     eligibility: UploadFile | None = None, framework: UploadFile | None = None):
    return campus.analyze(scope, text, (jd, eligibility, framework))


@router.post("", status_code=201)
def publish_campaign(scope: Scope, spec: Approved):
    return campus.create(scope, spec)


@router.get("")
def campaigns(scope: Scope):
    return campus.listing(scope)


@router.get("/{campaign_id}")
def campaign(scope: Scope, campaign_id: ID):
    return campus.details(scope, campaign_id)


@router.post("/{campaign_id}")
def update_campaign(scope: Scope, campaign_id: ID, data: Complete | Submit | Close | Outcome):
    return campus.action(scope, campaign_id, data)
