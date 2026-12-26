"""Preserve generated project and interview practice with saved skill tasks."""
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from alembic import op

revision = "0007_job_phases"
down_revision = "0006_live_jobs"
branch_labels = depends_on = None


def upgrade():
    columns = sa.inspect(op.get_bind()).get_columns("learning_roadmaps")
    if not any(column["name"] == "phases" for column in columns):
        op.add_column("learning_roadmaps", sa.Column("phases", JSONB()))


def downgrade():
    op.drop_column("learning_roadmaps", "phases")
