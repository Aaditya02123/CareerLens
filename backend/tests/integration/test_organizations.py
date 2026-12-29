"""Signed users, real constraints and separate sessions for each request."""
import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, insert, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app import worker
from app.core.database import Base, get_db
from app.core.security import create_access_token
from app.main import app
from app.models.auth import LoginSession
from app.models.organization import cohorts, invitations
from app.models.user import User
from app.models.resume import Resume
from app.core.security import hash_password
from app.repositories import tasks
from app.services import email_service


@pytest.fixture
def tenant(monkeypatch):
    url = os.getenv("TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Requires TEST_POSTGRES_URL")
    schema = "org_" + uuid4().hex
    engine = create_engine(url, execution_options={"schema_translate_map": {None: schema}})
    assert engine.dialect.name == "postgresql"
    monkeypatch.setenv("PLATFORM_ADMIN_IDS", "8")
    monkeypatch.delenv("TASK_QUEUE_KEY", raising=False)
    monkeypatch.setattr(email_service, "deliver", lambda *args: None)
    with engine.begin() as conn:
        conn.execute(CreateSchema(schema))
    try:
        Base.metadata.create_all(engine)
        headers = {}
        with Session(engine) as db, db.begin():
            now = tasks.now()
            for uid in range(1, 9):
                u = User(id=uid, name=f"Person {uid}", email=f"u{uid}@example.org", verified_at=now)
                db.add(u)
                db.flush()
                db.add(LoginSession(id=str(uid), user_id=uid, created=now, last_used=now,
                                    expires=now+600, device="test"))
                headers[uid] = {"Authorization": "Bearer " + create_access_token(u, str(uid))}

        def session():
            with Session(engine) as db:
                yield db
        monkeypatch.setitem(app.dependency_overrides, get_db, session)
        with TestClient(app) as client:
            def call(uid, method, path, status=200, **body):
                if "files" in body:
                    response = client.request(method, path, headers=headers[uid], **body)
                else:
                    response = client.request(method, path, headers=headers[uid], json=body or None)
                if status is None:
                    return response.status_code
                assert response.status_code == status, response.text
                if response.headers.get("content-type", "").startswith("text/csv"):
                    return response.text
                if status != 204:
                    return response.json()

            def institution(uid):
                key = call(uid, "POST", "/organizations", 201, name=f"College {uid}", kind="college")["id"]
                return f"/organizations/{key}"

            def join(org, uid, role="candidate", actor=1, cohort_id=None):
                pending = call(actor, "POST", org+"/invitations", 201, email=f"u{uid}@example.org",
                               role=role, cohort_id=cohort_id)
                call(uid, "POST", org+f"/invitations/{pending['id']}/respond", accept=True)
                return call(uid, "GET", org)["membership_id"]

            yield call, join, institution(1), institution(2), engine
    finally:
        with engine.begin() as conn:
            conn.execute(DropSchema(schema, cascade=True))
        engine.dispose()


def test_boundaries_and_enrollment(tenant):
    call, join, a, b, engine = tenant
    for outsider in (2, 8):
        call(outsider, "GET", a, 404)
        call(outsider, "GET", a+"/audit", 404)
        call(outsider, "POST", a+"/departments", 404, name="Forbidden")
    d = call(1, "POST", a+"/departments", 201, name="Computing")["id"]
    call(1, "POST", a+"/departments", 409, name="Computing")
    call(2, "POST", b+"/cohorts", 404, name="Foreign", department_id=d)
    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(insert(cohorts).values(organization_id=int(b.split("/")[-1]), department_id=d, name="Foreign"))
    c = call(1, "POST", a+"/cohorts", 201, department_id=d, name="2027")["id"]
    officer = join(a, 3, "placement_officer")
    call(3, "POST", a+"/invitations", 403, role="organization_admin", email="u4@example.org")
    call(3, "PATCH", a+f"/members/{officer}", 403, role="candidate")
    call(3, "GET", a+"/audit", 403)
    call(2, "POST", b+"/invitations", 404, role="candidate", email="u4@example.org", cohort_id=c)
    student = join(a, 4, actor=3, cohort_id=c)
    other = join(b, 4, actor=2)
    assert len(call(4, "GET", "/organizations")["memberships"]) == 2
    call(1, "DELETE", a+f"/members/{other}", 404)
    call(1, "PATCH", a+f"/members/{other}", 404, role="organization_admin")
    call(4, "PATCH", a+f"/members/{student}", 403, role="organization_admin")
    drive = call(3, "POST", a+"/drives", 201, name="Hiring", details="Round one", cohort_id=c)["id"]
    call(2, "DELETE", b+f"/drives/{drive}", 404)
    assert call(4, "GET", a)["drives"][0]["name"] == "Hiring"
    assert not call(4, "GET", b)["drives"]
    assert "members" not in call(4, "GET", a)
    call(4, "DELETE", a+f"/members/{student}", 204)
    call(4, "GET", a, 404)
    assert call(4, "GET", b)["membership_id"] == other
    assert call(4, "GET", "/auth/me")["id"] == 4
    assert call(1, "GET", a+"/audit")[0]["event"] == "member.left"


def test_private_company_drive(tenant, monkeypatch):
    from app.models.resume_analysis import ResumeAnalysis
    call, join, a, b, engine = tenant
    d = call(1, "POST", a+"/departments", 201, name="CS")["id"]
    c = call(1, "POST", a+"/cohorts", 201, name="Group", department_id=d)["id"]
    join(a, 3, "placement_officer")
    mid = join(a, 4, cohort_id=c)
    join(a, 5)
    with Session(engine) as db, db.begin():
        r = Resume(user_id=4, original_filename="test.pdf", stored_filename=uuid4().hex, content_type="application/pdf")
        db.add(r)
        db.flush()
        db.add(ResumeAnalysis(resume_id=r.id, structured_resume={"projects":["Built with PostgreSQL"]}, categorized_skills={
            "skills":[{"name":"Python","category":"Programming Language"}]}))
    path = a+"/campaigns"
    draft = call(3, "POST", path+"/analyze", files={
        "jd": ("role.txt", b"Role: Backend Engineer\nPython and SQL required"),
        "eligibility": ("criteria.txt", b"2027 students"), "framework": ("round.txt", b"Technical interview")})
    assert "Python" in draft["skills"] and "Backend Engineer" in draft["roles"]
    call(3, "POST", path+"/analyze", 422, files={"jd":("file.pdf", b"not a pdf")})
    spec = dict(**draft, company="Example", deadline=tasks.now()+86400, attempts=2,
                questions=[dict(prompt="Choose a database", options=["Python","PostgreSQL"], correct=1)],
                approved=True, cohort_ids=[c])
    call(2, "POST", b+"/campaigns", 404, **spec)
    call(4, "POST", path, 403, **spec)
    call(3, "POST", path, 422, **{**spec, "approved":False})
    key = call(3, "POST", path, 201, **spec)["id"]
    endpoint = path+"/"+str(key)
    call(2, "GET", b+"/campaigns/"+str(key), 404)
    call(5, "GET", endpoint, 404)
    assert call(5, "GET", path) == []
    assert call(3, "GET", endpoint)["students"][0]["coverage"] is None
    data = call(4, "GET", endpoint)
    assert "correct" not in data["requirements"]["questions"][0]
    from app.services.practice_role import practice_role
    with Session(engine) as db:
        role = data["students"][0]["practice_roles"][0]
        assert practice_role(role, db, 4).required_skills == draft["skills"]
        assert not practice_role(role, db, 5).required_skills
    assert data["students"][0]["matched"] == ["Python"]
    assert data["students"][0]["roadmap"][0]["skill"] == "SQL"
    assert data["students"][0]["coverage"] == 50
    assert data["students"][0]["roadmap"][0]["status"] == "partial"
    assert data["students"][0]["roadmap"][0]["links"]
    assert data["students"][0]["roadmap"][0]["minimum"] > 0
    call(4,"PATCH",a+"/progress-sharing",share_progress=True)
    call(4,"POST",endpoint,action="complete",skill="SQL",done=True)
    call(4,"POST",endpoint,action="submit",attempt=1,answers=[0])
    call(4,"POST",endpoint,409,action="submit",attempt=1,answers=[1])
    call(4,"POST",endpoint,action="submit",attempt=2,answers=[1])
    call(4,"POST",endpoint,409,action="submit",attempt=3,answers=[1])
    status = call(3,"GET",endpoint)["students"][0]
    assert status["completed"] == 1 and status["coverage"] == 50
    assert [r["score"] for r in status["attempts"]] == [0,100] and not status["outcome"]
    profile = call(4,"GET","/profile/evidence")
    assert profile["opportunities"][0]["id"] == key
    assert profile["assessments"] == [{"company":"Example","score":100}]
    assert "SQL" in profile["completed"] and "SQL" not in profile["skills"]
    assert call(5,"GET","/profile/evidence")["opportunities"] == []
    outcome = dict(action="outcome", member_id=mid, outcome="selected", source="HR notice")
    call(4,"POST",endpoint,403,**outcome)
    call(3,"POST",endpoint,**outcome)
    assert call(4,"GET",endpoint)["students"][0]["outcome"] == "selected"
    monkeypatch.setattr("app.services.campus.current_time",lambda: spec["deadline"]+1)
    call(4,"POST",endpoint,409,action="complete",skill="SQL",done=False)


def test_review_scope_and_personal_privacy(tenant):
    call, join, a, b, engine = tenant
    mentor = join(a, 3, "mentor")
    student = join(a, 4)
    with Session(engine) as db, db.begin():
        resume = Resume(user_id=4, original_filename="private.pdf", stored_filename=uuid4().hex,
                        content_type="application/pdf")
        db.add(resume)
        db.flush()
        file_id = resume.id
    for outsider in (1, 2, 3, 8):
        call(outsider, "GET", f"/me/documents/{file_id}", 403)
        call(outsider, "DELETE", f"/me/documents/{file_id}", 403)
        assert not call(outsider, "GET", "/me/documents")
    join(a, 5, "mentor")
    join(a, 6)
    other = join(b, 3, "mentor", actor=2)
    payload = dict(mentor_id=mentor, candidate_id=student, prompt="Explain joins")
    call(1, "POST", a+"/reviews", 422, **payload, resume_id=4)
    call(1, "POST", a+"/reviews", 404, **{**payload, "mentor_id": other})
    rid = call(1, "POST", a+"/reviews", 201, **payload)["id"]
    path = f"/reviews/{rid}"
    assert [m["id"] for m in call(3, "GET", a)["members"]] == [student]
    assert not call(3, "GET", b)["reviews"]
    call(3, "POST", b+path+"/feedback", 404, text="invalid")
    call(3, "POST", a+path+"/feedback", 409, text="early")
    call(6, "POST", a+path+"/submit", 404, text="wrong student")
    call(4, "POST", a+path+"/submit", text="private work")
    call(4, "POST", a+path+"/submit", 409, text="rewrite")
    call(5, "POST", a+path+"/feedback", 404, text="wrong mentor")
    call(1, "POST", a+path+"/feedback", 403, text="wrong role")
    assert "private work" not in str(call(1, "GET", a))
    assert "private work" not in str(call(1, "GET", a+"/audit"))
    call(3, "POST", a+path+"/feedback", text="Include an outer join")
    assert call(4, "GET", a)["reviews"][0]["feedback"] == "Include an outer join"
    call(2, "DELETE", b+path, 404)
    call(1, "DELETE", a+f"/members/{mentor}", 204)
    call(3, "GET", a, 404)
    assert not call(4, "GET", a)["reviews"]
    assert call(4, "GET", "/me/documents")[0]["id"] == file_id


def test_account_erasure_and_limited_recovery(tenant):
    call, join, a, b, engine = tenant
    officer = join(a, 3, "placement_officer")
    other = join(b, 5, "placement_officer", actor=2)
    join(b, 1, actor=2)
    call(8, "PATCH", "/admin"+a, 409, recover_member_id=officer)
    password = uuid4().hex
    with Session(engine) as db, db.begin():
        db.get(User, 1).password_hash = hash_password(password)
    assert len(call(1, "GET", "/me/export")["organizations"]["memberships"]) == 2
    call(1, "DELETE", "/auth/account", 204, current_password=password)
    call(1, "GET", "/organizations", 401)
    assert all(m["name"] != "Person 1" for m in call(2, "GET", b)["members"])
    call(8, "PATCH", "/admin"+a, 404, recover_member_id=other)
    call(8, "PATCH", "/admin"+a, 204, recover_member_id=officer)
    assert call(3, "GET", a)["role"] == "organization_admin"
    assert call(3, "GET", a+"/audit")[0]["event"] == "platform.admin_recovered"


def test_invitation_replay_expiry_roles_and_suspension(tenant):
    call, join, a, b, engine = tenant
    call(1, "POST", a+"/invitations", 422, email="u4@example.org", role="platform_admin")
    key = call(1, "POST", a+"/invitations", 201, email="U4@example.org", role="mentor")["id"]
    path = f"/invitations/{key}"
    call(1, "POST", a+"/invitations", 409, email="u4@example.org", role="candidate")
    assert not call(5, "GET", "/organizations")["invitations"]
    call(5, "POST", a+path+"/respond", 404, accept=True)
    call(4, "POST", b+path+"/respond", 404, accept=True)
    call(2, "DELETE", b+path, 404)
    with engine.begin() as conn:
        conn.execute(update(invitations).values(expires=1))
    call(4, "POST", a+path+"/respond", 404, accept=True)
    key = call(1, "POST", a+"/invitations", 201, email="u4@example.org", role="mentor")["id"]
    with ThreadPoolExecutor(2) as pool:
        def accept(_):
            return call(4, "POST", a+f"/invitations/{key}/respond", None, accept=True)
        assert sorted(pool.map(accept, range(2))) == [200, 404]
    admin = call(1, "GET", a)["membership_id"]
    call(1, "DELETE", a+f"/members/{admin}", 409)
    second = join(a, 5, "organization_admin")
    call(1, "PATCH", a+f"/members/{second}", role="candidate")
    call(5, "GET", a+"/audit", 403)
    call(1, "GET", "/admin/organizations", 403)
    call(1, "PATCH", "/admin"+a, 403, suspended=True)
    call(8, "PATCH", "/admin"+a, 204, suspended=True)
    call(1, "GET", a, 403)
    call(4, "GET", a, 403)
    call(2, "GET", b)
    call(8, "PATCH", "/admin"+a, 204, suspended=False)
    assert call(1, "GET", a+"/audit")[0]["event"] == "platform.restored"


def test_queue_does_not_notify_revoked_invite(tenant, monkeypatch):
    call, _, a, _, engine = tenant
    monkeypatch.setenv("TASK_QUEUE_KEY", Fernet.generate_key().decode())
    sent = []
    monkeypatch.setattr(email_service, "deliver", lambda to, *args: sent.append(to))
    for uid in (5, 6):
        item = call(1, "POST", a+"/invitations", 201, email=f"u{uid}@example.org", role="candidate")
        assert item["delivery"] == "queued"
        if uid == 5:
            call(1, "DELETE", a+f"/invitations/{item['id']}", 204)
        with Session(engine) as db:
            job = tasks.claim(db)
            db.commit()
        worker.execute(job[0], job[1], engine)
    assert sent == ["u6@example.org"]


def test_import_preview_and_confirm(tenant):
    call, join, a, b, _ = tenant
    join(a, 3, "placement_officer")
    join(a, 4)
    path = a+"/student-import"
    csv = "name,email,cohort_id\nA,u4@example.org,\nB,bad,\nC,u5@example.org,\nD,U5@example.org,\nE,u6@example.org,99"
    call(4, "POST", path, 403, csv_text=csv)
    call(3, "POST", path, 422, csv_text="role,email\nadmin,u5@example.org")
    preview = call(3, "POST", path, csv_text=csv)
    assert [r["status"] for r in preview["rows"]] == ["Enrolled","Invalid email","Ready","Duplicate","Unknown cohort"]
    assert not call(5, "GET", "/organizations")["invitations"]
    confirm = preview["confirmation"]
    call(1, "POST", path, 409, csv_text=csv, confirmation=confirm)
    call(3, "POST", path, 409, csv_text=csv+"0", confirmation=confirm)
    assert call(3, "POST", path, csv_text=csv, confirmation=confirm)["invited"] == 1
    call(3, "POST", path, 409, csv_text=csv, confirmation=confirm)
    assert call(5, "GET", "/organizations")["invitations"][0]["role"] == "candidate"
    assert not call(5, "GET", "/organizations")["memberships"]


def test_dashboard_and_scoped_report(tenant):
    from app.models.resume_analysis import ResumeAnalysis
    from app.models.jobs import Job
    from app.models.learning_roadmap_db import LearningRoadmap, LearningRoadmapItem
    call, join, a, b, engine = tenant
    d = call(1, "POST", a+"/departments", 201, name="Engineering")["id"]
    cohort = call(1, "POST", a+"/cohorts", 201, name="A", department_id=d,
                  batch="2027", semester="6", branch="CS")["id"]
    officer = join(a, 3, "placement_officer")
    student = join(a, 4, cohort_id=cohort)
    join(b, 4, actor=2)
    mentor = join(a, 5, "mentor")
    join(a, 6)
    with Session(engine) as db, db.begin():
        db.get(User, 4).name = "=formula"
        resume = Resume(user_id=4, original_filename="private.pdf", stored_filename=uuid4().hex,
                        content_type="application/pdf")
        db.add(resume)
        db.flush()
        db.add(ResumeAnalysis(resume_id=resume.id, structured_resume={}, categorized_skills={}))
        job = Job(title="Test", description="SQL", source="manual")
        db.add(job)
        db.flush()
        plan = LearningRoadmap(resume_id=resume.id, job_id=job.id)
        db.add(plan)
        db.flush()
        for skill, state in (("SQL", "in_progress"), ("Python", "completed")):
            db.add(LearningRoadmapItem(roadmap_id=plan.id, skill=skill, progress_status=state,
                                       skill_gap_status="missing", priority="high", reason="Test"))
    path = a+f"/students/{student}"
    call(4, "GET", a+"/students", 403)
    call(2, "GET", b+f"/students/{student}", 404)
    call(5, "GET", path, 404)
    assert call(3, "GET", path)["analyzed"] is None
    call(4, "PATCH", a+"/progress-sharing", share_progress=True, support_requested=True)
    assert call(2, "GET", b+"/students")["counts"]["analyzed"] == 0
    call(3, "PUT", path+"/mentor", 403, mentor_id=officer)
    call(3, "PUT", path+"/mentor", mentor_id=mentor)
    assert call(5, "GET", path)["analyzed"]
    assert call(5, "GET", a+"/students")["total"] == 1
    result = call(3, "GET", a+"/students?batch=2027&support=true&semester=6&branch=CS")
    assert result["total"] == result["counts"]["analyzed"] == 1
    assert result["rows"][0]["progress"] == 50
    assert result["gaps"] == [["SQL", 1]]
    assert len(call(3, "GET", a+"/students?size=1&page=2")["rows"]) == 1
    report = call(5, "GET", a+"/students.csv")
    assert "'=formula" in report and "Person 6" not in report and "private.pdf" not in report
    call(4, "PATCH", a+"/progress-sharing", share_progress=False)
    assert call(5, "GET", path)["analyzed"] is None
    call(3, "PUT", path+"/mentor", mentor_id=None)
    call(5, "GET", path, 404)
