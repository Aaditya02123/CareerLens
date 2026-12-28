"""Company announcements are never copied to the shared jobs catalog."""
import re
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import HTTPException
from pydantic import ValidationError

from app.models.campus import campaigns
from app.models.organization import cohorts, members
from app.repositories import campus as repo
from app.repositories.auth_repository import current_time
from app.services import resume_service
from app.services.practice_role import drive_roles
from app.services.organizations import ADMIN, OFFICER, STUDENT, found, require
from app.services.skill_extractor import extract_skills
from app.services.matching_service import match_requirements
from app.services.skill_gap_service import classify_gaps
from app.services.learning_roadmap_service import roadmap_steps
from app.services.learning_effort_service import estimate_learning_effort
from app.services.learning_resource_service import get_learning_resources_for_skill, phase_link


def document(upload):
    if not upload:
        return ""
    suffix = Path(upload.filename or "").suffix.lower()
    raw = upload.file.read(800001)
    require(0 < len(raw) <= 800000 and suffix in {".txt",".pdf",".docx"}, 422,
            "Upload a readable PDF, DOCX or UTF-8 text document under 800 KB.")
    try:
        if suffix == ".txt":
            text = raw.decode("utf-8-sig")
        else:
            with TemporaryDirectory() as folder:
                path = Path(folder)/("document"+suffix)
                path.write_bytes(raw)
                text = resume_service._extract_validated(path, path.name).text
    except (ValueError, OSError, resume_service.UnsupportedResumeTypeError, resume_service.ResumeExtractionError):
        raise HTTPException(422, "Document could not be read. Paste the text instead.") from None
    require(text.strip() and "\x00" not in text and len(text) <= 30000, 422, "Use 1–30,000 text characters per file.")
    return text


def analyze(w, text, files):
    w.allow(ADMIN, OFFICER)
    jd, eligibility, framework = map(document, files)
    jd = (text+"\n"+jd).strip()
    require(10 <= len(jd) <= 30000 and "\x00" not in jd, 422, "Provide 10–30,000 characters of job description.")
    lines = [x.strip(" •-\t") for x in jd.splitlines() if x.strip()]

    def matching(pattern):
        return [line for line in lines if re.search(pattern, line, re.I)]

    titles = matching(r"^(?:job title|roles?|position|designation)\s*[:–-]|\b(engineer|developer|analyst|consultant|associate|designer|intern)\b")
    roles = [re.sub(r"^(?:job title|roles?|position|designation)\s*[:–-]\s*", "", x, flags=re.I)
             for x in titles if len(x) <= 130]
    eligibility = eligibility or "\n".join(matching(r"eligib|cgpa|backlog|graduat|degree|percentage|batch"))
    framework = framework or "\n".join(matching(r"round|assessment|interview|aptitude|coding test|selection"))
    skills = extract_skills(jd+"\n"+eligibility+"\n"+framework).skills
    lines.extend(framework.splitlines())
    topics = matching(r"syllabus|topics|aptitude|reasoning|data structures|algorithms|communication")
    return dict(description=jd, eligibility=eligibility, framework=framework,
                roles=list(dict.fromkeys(roles))[:10], skills=skills,
                topics=list(dict.fromkeys(skills+[x for x in topics if len(x)<=120]))[:60])


def create(w, spec):
    w.allow(ADMIN, OFFICER)
    require(spec.deadline > current_time(), 422, "Choose a future deadline.")
    for group in spec.cohort_ids:
        w.item(cohorts, group)
    key = repo.publish(w.scope, spec, current_time())
    return w.finish("campaign.created", key)


def access(w, key):
    row = w.item(campaigns, key)
    if w.me.role == STUDENT:
        found(row.published and w.me.cohort_id in row.spec["cohort_ids"])
    else:
        w.allow(ADMIN, OFFICER)
    return row


def opened(row):
    return not row.closed and row.spec["deadline"] > current_time()


def summary(row):
    spec = row.spec
    return dict(id=row.id, company=spec["company"], roles=spec["roles"], deadline=spec["deadline"],
                active=opened(row))


def listing(w):
    w.allow(ADMIN, OFFICER, STUDENT)
    filters = []
    if w.me.role == STUDENT:
        filters = [campaigns.c.id.in_(repo.visible(w.scope, w.me.cohort_id)), campaigns.c.published.is_not(None)]
    return [summary(row) for row in reversed(w.scope.rows(campaigns, *filters))]


def plan(db, resume_id, skills, completed):
    try:
        groups = classify_gaps(db, resume_id, skills)
    except (ValidationError, OSError, RuntimeError):
        groups = classify_gaps(db, None, skills)
    result = roadmap_steps(*groups)
    for step in result:
        skill = step["skill"]
        effort = estimate_learning_effort(skill, step["status"])
        if resume_id is None:
            step.update(status="unknown", reason="Analyze a resume to personalize this step.")
        step.update(done=skill in completed, minimum=effort.minimum_hours, maximum=effort.maximum_hours,
                    links=[phase_link(r) for r in get_learning_resources_for_skill(skill)])
    return result


def details(w, key):
    row = access(w, key)
    s, spec = w.scope, row.spec
    personal = w.me.role == STUDENT
    people = [w.me] if personal else repo.roster(s, spec["cohort_ids"])
    ids = [p.id for p in people]
    evidence = repo.evidence(s, ids, personal)
    history = {r.member_id:r for r in repo.records(s, key, ids)}
    role = drive_roles(spec, key)
    practice = {}
    for mid, _, score in repo.interviews(s, ids, row, role, personal):
        practice.setdefault(mid, []).append(float(score) if score is not None else None)
    result = []
    for person in people:
        entry = history.get(person.id, {})
        matched, missing, coverage = [], spec["skills"], None
        if person.id in evidence:
            try:
                matched, missing, fraction = match_requirements(evidence[person.id][1], spec["skills"])
                coverage = round(100*fraction, 1)
            except ValidationError:
                pass
        completed = entry.get("completed", [])
        item = dict(member_id=person.id, coverage=coverage, attempts=entry.get("attempts", []),
                    outcome=entry.get("outcome"), source=entry.get("source"), interviews=practice.get(person.id, []),
                    completed=len(set(completed) & set(missing)), total=len(missing))
        if personal:
            rid = evidence[person.id][0] if coverage is not None else None
            item.update(matched=matched, roadmap=plan(w.db, rid, missing, completed), practice_roles=role)
        else:
            item.update(name=person.name, cohort_id=person.cohort_id)
        result.append(item)
    public = {**spec,"questions":[dict(prompt=q["prompt"], options=q["options"]) for q in spec["questions"]]}
    return dict(**summary(row), requirements=public, students=result)


def action(w, key, data):
    row = access(w, key)
    spec, s = row.spec, w.scope
    if data.action == "close":
        w.allow(ADMIN, OFFICER)
        s.change(campaigns, key, closed=True)
    elif data.action == "outcome":
        w.allow(ADMIN, OFFICER)
        student = w.item(members, data.member_id)
        found(student.role == STUDENT and student.cohort_id in spec["cohort_ids"])
        repo.save(s, key, student.id, outcome=data.outcome, source=data.source)
        s.log(w.user.id, "company."+data.outcome, student.id)
    else:
        w.allow(STUDENT)
        require(opened(row), 409, "Drive deadline has passed or the officer closed it.")
        entries = repo.records(s, key, [w.me.id])
        entry = entries[0] if entries else {}
        if data.action == "complete":
            require(data.skill in spec["skills"], 422, "Unknown requirement.")
            done = set(entry.get("completed", []))
            (done.add if data.done else done.discard)(data.skill)
            repo.save(s, key, w.me.id, completed=sorted(done))
        else:
            questions, attempts = spec["questions"], entry.get("attempts", [])
            require(data.attempt == len(attempts)+1 and data.attempt <= spec["attempts"], 409,
                    "Attempt unavailable. Refresh your results.")
            require(len(data.answers) == len(questions) and all(0 <= a < len(q["options"])
                    for a,q in zip(data.answers,questions)), 422, "Answer every question.")
            score = sum(a == q["correct"] for a,q in zip(data.answers,questions))
            attempts = attempts+[dict(at=current_time(), score=round(score*100/len(questions),1))]
            repo.save(s, key, w.me.id, attempts=attempts)
    return w.finish("campaign."+data.action, key)
