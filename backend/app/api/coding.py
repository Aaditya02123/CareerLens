from typing import Annotated
from fastapi import APIRouter, Depends, Path
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.coding import Assignment, Attempt, Draft, Interview, Language
from app.services.coding import Coding
from app.services.coding_interview import start


router = APIRouter(prefix="/coding/{scope}", tags=["Coding assessments"])


Key = Annotated[int, Path(gt=0, lt=2147483648)]


def access(scope: Annotated[int, Path(ge=0, lt=2147483648)], db: Session = Depends(get_db), user=Depends(get_current_user)):
    return Coding(db, user, scope)


@router.get("")
def coding_bank(service: Coding = Depends(access)):
    return service.catalog()


@router.post("", status_code=201)
def create_coding_version(body: Draft, service: Coding = Depends(access)):
    return service.draft(body)


@router.post("/{key}/verify/{language}")
def verify_solution(key: Key, language: Language, service: Coding = Depends(access)):
    return service.verify(key, language)


@router.post("/{key}/publish")
def publish_coding(key: Key, service: Coding = Depends(access)):
    return service.publish(key)


@router.post("/{key}/assign")
def assign_coding(key: Key, body: Assignment, service: Coding = Depends(access)):
    return service.assign(key, body)


@router.post("/{key}/attempt")
def coding_attempt(key: Key, body: Attempt, service: Coding = Depends(access)):
    return service.attempt(key, body)


@router.post("/{key}/interview")
def coding_interview(key: Key, body: Interview, service: Coding = Depends(access)):
    return start(service, key, body.resume_id)
