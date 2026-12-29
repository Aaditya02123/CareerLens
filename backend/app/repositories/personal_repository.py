from sqlalchemy import delete, select

from app.core.database import Base
from app.models.privacy import PendingRemoval
from app.models.task import Task
from app.repositories.usage import finish_task
from app.repositories.auth_repository import active, current_time, sessions


def personal_graph(uid, resume_id=None):
    """One ownership graph for data access and child-first erasure."""
    tables = Base.metadata.tables
    def ids(name, key, parents):
        table = tables[name]
        return select(table.c.id).where(table.c[key].in_(parents))

    users = [uid]
    resumes = ids("resumes", "user_id", users)
    if resume_id is not None:
        resumes = resumes.where(tables["resumes"].c.id == resume_id)
    plans = ids("interview_blueprints", "resume_id", resumes)
    runs = ids("interview_execution_sessions", "blueprint_id", plans)
    answers = ids("interview_execution_answers", "session_id", runs)
    evaluations = ids("interview_answer_evaluations", "session_id", runs)
    legacy = ids("interview_sessions", "resume_id", resumes).where(tables["interview_sessions"].c.user_id == uid)
    maps = ids("learning_roadmaps", "resume_id", resumes)
    for names, key, parents in [
        ("interview_criterion_evaluations", "evaluation_id", evaluations),
        ("interview_code_submissions", "answer_id", answers),
        ("interview_answer_evaluations interview_scorecards interview_adaptive_decisions "
         "interview_proctoring_events interview_execution_answers interview_session_questions", "session_id", runs),
        ("interview_execution_sessions interview_blueprint_questions interview_blueprint_competencies "
         "interview_blueprint_rubric_criteria", "blueprint_id", plans),
        ("interview_answers interview_questions", "session_id", legacy),
        ("learning_roadmap_items", "roadmap_id", maps),
        ("interview_sessions", "id", legacy),
        ("learning_roadmaps interview_blueprints github_repo_dossiers resume_analysis", "resume_id", resumes),
        ("resumes", "id", resumes),
    ]:
        for name in names.split():
            table = tables[name]
            yield table, table.c[key].in_(parents)
    if resume_id is None:
        for name in ("applications", "user_learning_preferences", "privacy_preferences", "coding_work"):
            table = tables[name]
            yield table, table.c.user_id == uid


def erase_documents(db, uid, resume_id=None):
    if resume_id is not None:
        pending = select(Task.id).where(Task.owner == uid, Task.resume_id == resume_id,
                                        Task.finished.is_(None)).with_for_update()
        for task_id in db.scalars(pending):
            finish_task(db, task_id, "cancelled")
    for table, condition in personal_graph(uid, resume_id):
        if table.name == "resumes":
            for key, provider in db.execute(select(table.c.stored_filename,
                    table.c.storage_backend).where(condition)):
                db.add(PendingRemoval(key=key, provider=provider, due=current_time()))
        db.execute(delete(table).where(condition))


def export_data(db, user):
    from app.repositories.organizations import personal_export
    data = {"account": {"name": user.name, "email": user.email, "id": user.id,
                        "created_at": user.created_at, "verified_at": user.verified_at}}
    for table, condition in personal_graph(user.id):
        data[table.name] = [dict(row) for row in db.execute(select(table).where(condition)).mappings()]
    data["devices"] = [dict(device=s.device, created=s.created, last_used=s.last_used)
                       for s in sessions(db, user.id) if active(s, current_time())]
    data["organizations"] = personal_export(db, user.id)
    return data
