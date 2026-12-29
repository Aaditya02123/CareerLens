"""Per-document review, target and preferred version."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0016_career_evidence"
down_revision = "0015_company_drives"


def upgrade():
    existing = {col["name"] for col in sa.inspect(op.get_bind()).get_columns("resume_analysis")}
    if "review" not in existing:
        op.add_column("resume_analysis", sa.Column("review", JSONB))
    if "preferred" not in existing:
        op.add_column("resume_analysis", sa.Column("preferred", sa.Boolean, nullable=False, server_default=sa.false()))


def downgrade():
    op.drop_column("resume_analysis", "preferred")
    op.drop_column("resume_analysis", "review")
