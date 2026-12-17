"""Store role thresholds, word timings and code runs."""
import sqlalchemy as sa
from alembic import op
from app.models.interview_execution import InterviewCodeSubmission

revision = "0003_interview_evidence"
down_revision = "0002_github_dossier"


def upgrade():
    bind = op.get_bind()
    # The baseline already creates current metadata on a new database.
    for table, column in [
        ("interview_blueprints", sa.Column("fit_threshold_strong", sa.Integer, nullable=False, server_default="70")),
        ("interview_blueprints", sa.Column("fit_threshold_neutral", sa.Integer, nullable=False, server_default="50")),
        ("interview_execution_answers", sa.Column("speech_words", sa.JSON)),
    ]:
        if column.name not in {c["name"] for c in sa.inspect(bind).get_columns(table)}:
            op.add_column(table, column)
    InterviewCodeSubmission.__table__.create(bind, checkfirst=True)


def downgrade():
    op.drop_table("interview_code_submissions")
    op.drop_column("interview_execution_answers", "speech_words")
    op.drop_column("interview_blueprints", "fit_threshold_neutral")
    op.drop_column("interview_blueprints", "fit_threshold_strong")
