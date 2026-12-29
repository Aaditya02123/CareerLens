"""Versioned coding questions and assigned submissions."""
from alembic import op
import sqlalchemy as sa
from app.models.coding_v1 import tables

revision = "0017_coding"
down_revision = "0016_career_evidence"


def upgrade():
    bind = op.get_bind()
    metadata = sa.MetaData()
    metadata.reflect(bind=bind, only=["organizations", "org_memberships", "users", "interview_execution_sessions"])
    for table in tables(metadata):
        table.create(bind, checkfirst=True)


def downgrade():
    op.drop_table("coding_work")
    op.drop_table("coding_versions")
