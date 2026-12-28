"""Account entitlements, monthly reservation ledger and stored bytes."""
import sqlalchemy as sa
from alembic import op

revision = "0012_usage"
down_revision = "0011_background_tasks"
branch_labels = depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    if "size_bytes" not in {col["name"] for col in inspector.get_columns("resumes")}:
        op.add_column("resumes", sa.Column("size_bytes", sa.BigInteger()))
    if not inspector.has_table("usage_entitlements"):
        op.create_table("usage_entitlements",
            sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("plan", sa.String(40), nullable=False),
            sa.Column("minute", sa.Integer, nullable=False),
            sa.Column("requests", sa.Integer, nullable=False))
    if inspector.has_table("usage_events"):
        return
    op.create_table("usage_events",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("period", sa.String(7), nullable=False),
        sa.Column("created", sa.Integer, nullable=False),
        sa.Column("metric", sa.String(32), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("units", sa.BigInteger, nullable=False),
        sa.Column("task_id", sa.String(32)),
        sa.Column("operation", sa.String(48)),
        sa.Column("provider", sa.String(32)),
        sa.Column("model", sa.String(200)),
        sa.Column("input_tokens", sa.Integer),
        sa.Column("output_tokens", sa.Integer),
        sa.Column("cost_micros", sa.BigInteger))
    op.create_index("ix_usage_owner_period", "usage_events", ["user_id", "period", "metric", "status"])
    op.create_index("ix_usage_period", "usage_events", ["period", "status"])
    op.create_index("ix_usage_task", "usage_events", ["task_id"])


def downgrade():
    op.drop_table("usage_events")
    op.drop_table("usage_entitlements")
    op.drop_column("resumes", "size_bytes")
