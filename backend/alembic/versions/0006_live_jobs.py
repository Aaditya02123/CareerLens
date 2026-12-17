"""Cache provider results separately from job identity."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0006_live_jobs"
down_revision = "0005_ai_exemplar"
branch_labels = depends_on = None


def upgrade():
    for key in ("salary_text", "work_mode", "search_query_tag"):
        op.add_column("jobs", sa.Column(key, sa.String()))
    op.add_column("jobs", sa.Column("posted_at", sa.DateTime(timezone=True)))
    op.add_column("jobs", sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.create_table("job_search_cache", sa.Column("query_hash", sa.String(), primary_key=True),
                    sa.Column("location", sa.String(), nullable=False),
                    sa.Column("source", sa.String(), nullable=False),
                    sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
                    sa.Column("job_ids", JSONB(), nullable=False))


def downgrade():
    op.drop_table("job_search_cache")
    for key in ("salary_text", "work_mode", "search_query_tag", "posted_at", "is_active"):
        op.drop_column("jobs", key)
