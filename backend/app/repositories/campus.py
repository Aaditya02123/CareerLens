from datetime import datetime, UTC
from sqlalchemy import select, update, insert
from app.models.campus import campaigns, targets, progress
from app.models.organization import members, organizations
from app.models.resume import Resume
from app.models.resume_analysis import ResumeAnalysis
from app.models.interview_blueprint import InterviewBlueprint
from app.models.interview_execution import InterviewExecutionSession as Execution
from app.models.interview_scorecard import InterviewScorecard


def publish(scope, spec, now):
    key = scope.add(campaigns, spec=spec.model_dump(), published=now)
    scope.db.execute(targets.insert(), [
        dict(organization_id=scope.id, campaign_id=key, cohort_id=group)
        for group in spec.cohort_ids])
    return key


def records(scope, key, ids):
    return scope.db.execute(select(progress).where(
        scope.where(progress), progress.c.campaign_id == key,
        progress.c.member_id.in_(ids))).mappings().all()


def assigned_spec(db, user_id, key):
    return db.scalar(select(campaigns.c.spec).select_from(campaigns)
        .join(organizations, organizations.c.id == campaigns.c.organization_id)
        .join(targets, targets.c.campaign_id == campaigns.c.id)
        .join(members, members.c.cohort_id == targets.c.cohort_id)
        .where(campaigns.c.id == key, campaigns.c.published.is_not(None),
               campaigns.c.closed.is_(False), organizations.c.suspended.is_(False),
               members.c.organization_id == campaigns.c.organization_id,
               members.c.user_id == user_id, members.c.role == "candidate"))


def visible(scope, cohort_id):
    return select(targets.c.campaign_id).where(scope.where(targets), targets.c.cohort_id == cohort_id)


def active_count(scope, now, groups=None):
    filters = [campaigns.c.published.is_not(None), campaigns.c.closed.is_(False)]
    if groups is not None:
        ids = select(targets.c.campaign_id).where(scope.where(targets), targets.c.cohort_id.in_(groups))
        filters.append(campaigns.c.id.in_(ids))
    return sum(row.spec["deadline"] > now for row in scope.rows(campaigns, *filters))


def roster(scope, ids):
    return scope.roster(members.c.role == "candidate", members.c.cohort_id.in_(ids))


def evidence(scope, ids, personal):
    query = (select(members.c.id, Resume.id, ResumeAnalysis.categorized_skills)
             .select_from(members).join(Resume, Resume.user_id == members.c.user_id)
             .join(ResumeAnalysis, ResumeAnalysis.resume_id == Resume.id)
             .where(scope.where(members), members.c.id.in_(ids), members.c.role == "candidate")
             .order_by(ResumeAnalysis.created_at, ResumeAnalysis.id))
    if not personal:
        query = query.where(members.c.share_progress.is_(True))
    return {mid:(rid, skills) for mid, rid, skills in scope.db.execute(query)}


def interviews(scope, ids, campaign, role, personal):
    query = (select(members.c.id, Execution.id, InterviewScorecard.overall_score)
             .select_from(members).join(Resume, Resume.user_id == members.c.user_id)
             .join(InterviewBlueprint, InterviewBlueprint.resume_id == Resume.id)
             .join(Execution, Execution.blueprint_id == InterviewBlueprint.id)
             .outerjoin(InterviewScorecard, InterviewScorecard.session_id == Execution.id)
             .where(scope.where(members), members.c.id.in_(ids), InterviewBlueprint.target_role.in_(role),
                    Execution.answered_questions > 0, Execution.created_at >= datetime.fromtimestamp(campaign.published, UTC))
             .order_by(Execution.id))
    if not personal:
        query = query.where(members.c.share_progress.is_(True))
    return scope.db.execute(query)


def save(scope, cid, mid, **values):
    filters = (scope.where(progress), progress.c.campaign_id == cid, progress.c.member_id == mid)
    if not scope.db.execute(update(progress).where(*filters).values(**values)).rowcount:
        scope.db.execute(insert(progress).values(organization_id=scope.id, campaign_id=cid, member_id=mid, **values))
