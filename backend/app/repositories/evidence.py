from sqlalchemy import select, update
from app.models.resume import Resume
from app.models.resume_analysis import ResumeAnalysis as Analysis
from app.models.user import User
from app.models.jobs import Job
from app.models.learning_roadmap_db import LearningRoadmap as Plan, LearningRoadmapItem as Step
from app.models.interview_blueprint import InterviewBlueprint as Blueprint
from app.models.interview_execution import InterviewExecutionSession as Run
from app.models.interview_scorecard import InterviewAnswerEvaluation as Grade
from app.models.organization import members, organizations
from app.models.campus import campaigns, progress, targets


def select_version(db, uid, rid):
    db.scalar(select(User.id).where(User.id == uid).with_for_update())
    row = db.scalar(select(Analysis).join(Resume).where(
        Resume.user_id == uid, Resume.id == rid).with_for_update())
    if row:
        db.execute(update(Analysis).where(Analysis.preferred.is_(True),
            Analysis.resume_id.in_(select(Resume.id).where(Resume.user_id == uid))).values(preferred=False))
        row.preferred = True
    return row


def assigned_drives(db, uid):
    return db.execute(select(organizations.c.id.label("org"), organizations.c.name, campaigns.c.id, campaigns.c.spec)
        .select_from(members).join(organizations, organizations.c.id == members.c.organization_id)
        .join(targets, targets.c.cohort_id == members.c.cohort_id)
        .join(campaigns, campaigns.c.id == targets.c.campaign_id)
        .where(members.c.user_id == uid, members.c.role == "candidate", organizations.c.suspended.is_(False),
               campaigns.c.closed.is_(False), campaigns.c.published.is_not(None),
               campaigns.c.organization_id == members.c.organization_id))


def previous_target(db, uid, resume):
    if not resume.series or resume.version <= 1:
        return None
    previous = db.scalar(select(Analysis.review).join(Resume).where(
        Resume.user_id == uid, Resume.series == resume.series, Resume.version < resume.version
    ).order_by(Resume.version.desc()).limit(1))
    return (previous or {}).get("target")


def activities(db, uid):
    learning = db.execute(select(Step.skill, Step.progress_status).join(Plan).join(Resume)
                          .where(Resume.user_id == uid, Step.progress_status != "not_started"))
    grades = db.execute(select(Grade.competency_reference, Grade.weighted_score)
        .select_from(Grade).join(Run, Grade.session_id == Run.id).join(Blueprint).join(Resume)
        .where(Resume.user_id == uid).order_by(Grade.id))
    campus = db.execute(select(campaigns.c.spec, progress.c.completed, progress.c.attempts)
        .select_from(members).join(organizations, organizations.c.id == members.c.organization_id)
        .join(progress, progress.c.member_id == members.c.id)
        .join(campaigns, campaigns.c.id == progress.c.campaign_id)
        .join(targets, targets.c.campaign_id == campaigns.c.id)
        .where(members.c.user_id == uid, members.c.role == "candidate", organizations.c.suspended.is_(False),
               targets.c.cohort_id == members.c.cohort_id, campaigns.c.organization_id == members.c.organization_id))
    return learning, grades, campus


def plans(db, rid):
    return db.execute(select(Plan, Job).join(Job).where(Plan.resume_id == rid).with_for_update(of=Plan))
