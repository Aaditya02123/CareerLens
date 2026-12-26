"""Cache provider results separately from job identity."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0006_live_jobs"
down_revision = "0005_ai_exemplar"
branch_labels = depends_on = None


def upgrade():
    # 0001 and 0002 register current metadata, including later additions on fresh installs.
    inspector = sa.inspect(op.get_bind())
    present = {column["name"] for column in inspector.get_columns("jobs")}
    columns = [
        sa.Column("salary_text", sa.String()),
        sa.Column("work_mode", sa.String()),
        sa.Column("search_query_tag", sa.String()),
        sa.Column("posted_at", sa.DateTime(timezone=True)),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    ]
    for column in columns:
        if column.name not in present:
            op.add_column("jobs", column)
    if not inspector.has_table("job_search_cache"):
        op.create_table(
            "job_search_cache",
            sa.Column("query_hash", sa.String(), primary_key=True),
            sa.Column("location", sa.String(), nullable=False),
            sa.Column("source", sa.String(), nullable=False),
            sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("job_ids", JSONB(), nullable=False),
        )


def downgrade():
    op.drop_table("job_search_cache")
    for key in ("salary_text", "work_mode", "search_query_tag", "posted_at", "is_active"):
        op.drop_column("jobs", key)
