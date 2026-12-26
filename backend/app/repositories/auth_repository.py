import hashlib
import time

from sqlalchemy import case, delete, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from app.core.database import Base
from app.models.auth import AuthLimit, EmailAction, LoginSession, RefreshToken
from app.models.user import User


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def current_time():
    return int(time.time())


def active(session, now):
    return (session is not None and session.revoked is None and session.expires > now
            and session.last_used + 7 * 86400 > now)


def locked_user(db, *, uid=None, email=None):
    where = User.id == uid if uid is not None else User.email == email
    return db.scalar(select(User).where(where).with_for_update().execution_options(populate_existing=True))


def sessions(db, uid):
    return db.scalars(select(LoginSession).where(LoginSession.user_id == uid,
                      LoginSession.revoked.is_(None)).order_by(LoginSession.last_used.desc())).all()


def revoke(db, uid, sid=None):
    stmt = update(LoginSession).where(LoginSession.user_id == uid, LoginSession.revoked.is_(None))
    if sid is not None:
        stmt = stmt.where(LoginSession.id == sid)
    return db.execute(stmt.values(revoked=current_time())).rowcount


def clear_links(db, uid):
    db.execute(delete(EmailAction).where(EmailAction.user_id == uid))


def limit(db, group, identity, maximum, seconds=900):
    """Atomic shared fixed window. Count independently of any later failed sign-in."""
    now = current_time()
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else pg_insert
    key = digest(group + ":" + identity)
    expired = AuthLimit.expires <= now
    stmt = insert(AuthLimit).values(key=key, attempts=1, expires=now + seconds)
    stmt = stmt.on_conflict_do_update(index_elements=[AuthLimit.key], set_={
        "attempts": case((expired, 1), else_=AuthLimit.attempts + 1),
        "expires": case((expired, now + seconds), else_=AuthLimit.expires),
    }).returning(AuthLimit.attempts, AuthLimit.expires)
    count, until = db.execute(stmt).one()
    if count == 1:
        db.execute(delete(AuthLimit).where(expired))
    db.commit()
    return max(1, until - now) if count > maximum else 0


def clear_failures(db, email):
    db.execute(delete(AuthLimit).where(AuthLimit.key == digest("login:" + email)))


def rotation_pair(db, key):
    # Acquire locks in user -> session -> refresh order, including after password changes.
    info = db.execute(select(LoginSession.user_id, LoginSession.id).join(
        RefreshToken, RefreshToken.session_id == LoginSession.id
    ).where(RefreshToken.digest == key)).first()
    if not info:
        return None, None, None
    user = locked_user(db, uid=info.user_id)
    session = db.get(LoginSession, info.id, with_for_update=True, populate_existing=True)
    token = db.get(RefreshToken, key, with_for_update=True, populate_existing=True)
    return user, session, token


def remove_account(db, uid):
    """Delete owned graphs child-first. Never remove shared postings or other users."""
    tables = Base.metadata.tables
    def ids(name, key, parents):
        table = tables[name]
        return select(table.c.id).where(table.c[key].in_(parents))

    users = [uid]
    resumes = ids("resumes", "user_id", users)
    files = list(db.scalars(select(tables["resumes"].c.stored_filename).where(
        tables["resumes"].c.user_id == uid)))
    plans = ids("interview_blueprints", "resume_id", resumes)
    runs = ids("interview_execution_sessions", "blueprint_id", plans)
    answers = ids("interview_execution_answers", "session_id", runs)
    evaluations = ids("interview_answer_evaluations", "session_id", runs)
    legacy = ids("interview_sessions", "user_id", users)
    maps = ids("learning_roadmaps", "resume_id", resumes)
    logins = ids("login_sessions", "user_id", users)
    for names, key, parents in [
        ("refresh_tokens", "session_id", logins),
        ("email_actions login_sessions", "user_id", users),
        ("interview_criterion_evaluations", "evaluation_id", evaluations),
        ("interview_code_submissions", "answer_id", answers),
        ("interview_answer_evaluations interview_scorecards interview_adaptive_decisions "
         "interview_proctoring_events interview_execution_answers interview_session_questions", "session_id", runs),
        ("interview_execution_sessions interview_blueprint_questions interview_blueprint_competencies "
         "interview_blueprint_rubric_criteria", "blueprint_id", plans),
        ("interview_answers interview_questions", "session_id", legacy),
        ("learning_roadmap_items", "roadmap_id", maps),
        ("interview_sessions", "user_id", users),
        ("learning_roadmaps interview_blueprints github_repo_dossiers resume_analysis", "resume_id", resumes),
        ("resumes applications user_learning_preferences", "user_id", users),
        ("users", "id", users),
    ]:
        for name in names.split():
            table = tables[name]
            db.execute(delete(table).where(table.c[key].in_(parents)))
    return files
