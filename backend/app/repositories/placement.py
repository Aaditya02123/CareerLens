from sqlalchemy import select, insert, func

from app.models.organization import members, invitations, reviews
from app.models.placement import mentoring
from app.models.user import User
from app.models.resume import Resume
from app.models.resume_analysis import ResumeAnalysis
from app.models.interview_blueprint import InterviewBlueprint
from app.models.interview_execution import InterviewExecutionSession as Session, InterviewSessionAnswer
from app.models.learning_roadmap_db import LearningRoadmap, LearningRoadmapItem as Item
from app.repositories.auth_repository import current_time


def known_addresses(s):
    current = s.db.scalars(select(User.email).join(members).where(s.where(members)))
    pending = s.db.scalars(select(invitations.c.email).where(s.where(invitations),
                          invitations.c.expires > current_time()))
    return set(current), set(pending)


def assign(s, candidate, mentor):
    s.remove(mentoring, mentoring.c.candidate_id == candidate)
    if mentor:
        s.db.execute(insert(mentoring).values(organization_id=s.id, candidate_id=candidate, mentor_id=mentor))


def students(s, reviewer=None, student=None):
    stmt = (select(members.c.id, User.name, members.c.cohort_id, members.c.share_progress,
                   members.c.support_requested, mentoring.c.mentor_id)
            .select_from(members).join(User)
            .outerjoin(mentoring, (mentoring.c.candidate_id == members.c.id) & s.where(mentoring))
            .where(s.where(members), members.c.role == "candidate"))
    if reviewer:
        assigned = select(reviews.c.candidate_id).where(s.where(reviews), reviews.c.mentor_id == reviewer)
        stmt = stmt.where((mentoring.c.mentor_id == reviewer) | members.c.id.in_(assigned))
    if student:
        stmt = stmt.where(members.c.id == student)
    return s.db.execute(stmt.order_by(members.c.id)).mappings().all()


def activity(s, ids):
    # Only join consenting memberships. Never select source files or answer contents.
    shared = (select(members.c.id.label("mid"), Resume.id.label("rid")).select_from(members)
              .join(Resume, Resume.user_id == members.c.user_id)
              .where(s.where(members), members.c.share_progress.is_(True), members.c.id.in_(ids)).subquery())
    mid, rid = shared.c.mid, shared.c.rid
    analyzed = set(s.db.scalars(select(mid).join(ResumeAnalysis, ResumeAnalysis.resume_id == rid)))
    interviews = dict(s.db.execute(select(mid, func.count(func.distinct(Session.id)))
        .join(InterviewBlueprint, InterviewBlueprint.resume_id == rid)
        .join(Session, Session.blueprint_id == InterviewBlueprint.id)
        .join(InterviewSessionAnswer, InterviewSessionAnswer.session_id == Session.id).group_by(mid)).all())
    learning = s.db.execute(select(mid, Item.skill, Item.progress_status, Item.skill_gap_status)
        .join(LearningRoadmap, LearningRoadmap.resume_id == rid)
        .join(Item, Item.roadmap_id == LearningRoadmap.id).order_by(Item.id))
    return analyzed, interviews, learning


def assessment_rows(s, ids, reviewer, detail):
    fields = [reviews.c.id, reviews.c.candidate_id, reviews.c.mentor_id,
              reviews.c.submission.is_not(None).label("submitted"),
              reviews.c.feedback.is_not(None).label("reviewed")]
    if detail:
        fields.extend([reviews.c.prompt, reviews.c.feedback])
    stmt = select(*fields).where(s.where(reviews), reviews.c.candidate_id.in_(ids))
    if reviewer:
        stmt = stmt.where(reviews.c.mentor_id == reviewer)
    return s.db.execute(stmt.order_by(reviews.c.id)).mappings()
