"""Durable work and encrypted transient results."""
from alembic import op
import sqlalchemy as sa

revision = "0011_background_tasks"
down_revision = "0010_private_documents"
branch_labels = depends_on = None


def upgrade():
    # The initial baseline also creates current metadata on fresh installs.
    if sa.inspect(op.get_bind()).has_table("background_tasks"):
        return
    op.create_table("background_tasks",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("owner", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("resume_id", sa.Integer, sa.ForeignKey("resumes.id", ondelete="CASCADE"), index=True),
        sa.Column("sid", sa.String(64)),
        sa.Column("kind", sa.String(24), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("fingerprint", sa.String(64)),
        sa.Column("payload", sa.Text),
        sa.Column("result", sa.Text),
        sa.Column("created", sa.Integer, nullable=False),
        sa.Column("due", sa.Integer, nullable=False),
        sa.Column("finished", sa.Integer, index=True),
        sa.Column("attempts", sa.Integer, nullable=False),
        sa.Column("error", sa.String(180)))
    op.create_index("uq_task_processing_owner", "background_tasks", ["owner"], unique=True,
                    postgresql_where=sa.text("state = 'processing'"), sqlite_where=sa.text("state = 'processing'"))
    op.create_index("ix_task_ready", "background_tasks", ["state", "due"])
    op.create_index("ix_task_history", "background_tasks", ["owner", "created"])
    op.create_index("ix_task_duplicate", "background_tasks", ["owner", "fingerprint"], unique=True)


def downgrade():
    op.drop_table("background_tasks")
