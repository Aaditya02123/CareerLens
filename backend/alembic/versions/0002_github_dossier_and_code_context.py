"""Add GitHub dossier cache table and code_context/authenticity columns."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

from app.core.database import Base
import app.core.init_db  # noqa: F401

revision = "0002_github_dossier"
down_revision = "0001_baseline_and_password_auth"
branch_labels = None
depends_on = None


def _ensure_column(inspector, table_name: str, column: sa.Column) -> None:
    if table_name not in inspector.get_table_names():
        return
    cols = {c["name"] for c in inspector.get_columns(table_name)}
    if column.name not in cols:
        op.add_column(table_name, column)


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    Base.metadata.create_all(bind=bind)

    _ensure_column(
        inspector,
        "interview_blueprints",
        sa.Column("github_context", sa.JSON(), nullable=True),
    )
    _ensure_column(
        inspector,
        "interview_blueprint_questions",
        sa.Column("code_context", sa.JSON(), nullable=True),
    )
    _ensure_column(
        inspector,
        "interview_session_questions",
        sa.Column("code_context", sa.JSON(), nullable=True),
    )
    _ensure_column(
        inspector,
        "interview_scorecards",
        sa.Column("authenticity_summary", sa.JSON(), nullable=True),
    )


def downgrade() -> None:
    # Non-destructive upgrade strategy consistent with 0001_baseline_and_password_auth.
    pass
