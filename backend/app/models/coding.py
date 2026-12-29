from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, StrictInt, StringConstraints, model_validator
from app.core.database import Base
from app.models.coding_v1 import tables
from app.models.interview_execution import CodeRunRequest

versions, work = tables(Base.metadata)
Language = Literal["python", "javascript", "java", "c++"]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=6000, pattern=r"^[^\x00]+$")]
Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100, pattern=r"^[^\x00]+$")]
Identifier = Annotated[StrictInt, Field(gt=0, lt=2147483648)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Case(Input):
    stdin: str = Field(default="", max_length=4096, pattern=r"^[^\x00]*$")
    expected: str = Field(max_length=4096, pattern=r"^[^\x00]*$")
    points: StrictInt = Field(default=1, ge=1, le=100)


class Draft(Input):
    previous: Identifier | None = None
    title: Short
    description: Text
    input_format: Text
    output_format: Text
    constraints: Text
    skills: list[Short] = Field(min_length=1, max_length=10)
    difficulty: Literal["easy", "medium", "hard"]
    scoring: Literal["weighted", "all_or_nothing"]
    samples: list[Case] = Field(min_length=1, max_length=4)
    hidden: list[Case] = Field(min_length=1, max_length=6)
    solutions: dict[Language, Annotated[str, StringConstraints(min_length=1, max_length=32000, pattern=r"^[^\x00]+$")]] = Field(min_length=1)

    @model_validator(mode="after")
    def check_suite(self):
        inputs = [case.stdin.rstrip() for case in self.samples + self.hidden]
        if len(inputs) != len(set(inputs)) or any(not s.strip() for s in self.solutions.values()):
            raise ValueError("Provide distinct inputs and nonempty solutions.")
        return self


class Assignment(Input):
    member_id: Identifier | None = None
    cohort_id: Identifier | None = None

    @model_validator(mode="after")
    def one_target(self):
        if bool(self.member_id) == bool(self.cohort_id):
            raise ValueError("Choose one candidate or cohort.")
        return self


class Attempt(CodeRunRequest):
    action: Literal["run", "submit"]


class Interview(Input):
    resume_id: Identifier
