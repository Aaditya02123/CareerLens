"""Allow resume practice without inserting a job into the shared catalog."""
from alembic import op
import sqlalchemy as sa

revision = "0008_practice_role"
down_revision = "0007_job_phases"
branch_labels = depends_on = None


def upgrade():
    op.alter_column("interview_blueprints", "job_id", existing_type=sa.Integer(), nullable=True)


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT 1 FROM interview_blueprints WHERE job_id IS NULL)")):
        raise RuntimeError("Assign real jobs to role-only interviews before downgrade.")
    op.alter_column("interview_blueprints", "job_id", existing_type=sa.Integer(), nullable=False)
