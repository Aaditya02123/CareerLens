"""Verification, rotating sessions, recovery and shared throttling."""
from alembic import op
import sqlalchemy as sa

revision = "0009_auth_sessions"
down_revision = "0008_practice_role"
branch_labels = depends_on = None


def upgrade():
    # Older baselines also load live metadata on a fresh install.
    inspector = sa.inspect(op.get_bind())
    existing = {col["name"] for col in inspector.get_columns("users")}
    for column in ("verified_at", "deactivated_at"):
        if column not in existing:
            op.add_column("users", sa.Column(column, sa.Integer()))
    if not inspector.has_table("login_sessions"):
        op.create_table("login_sessions",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("device", sa.String(220), nullable=False),
            sa.Column("created", sa.Integer(), nullable=False),
            sa.Column("last_used", sa.Integer(), nullable=False),
            sa.Column("expires", sa.Integer(), nullable=False),
            sa.Column("revoked", sa.Integer()))
    if not inspector.has_table("refresh_tokens"):
        op.create_table("refresh_tokens",
            sa.Column("digest", sa.String(64), primary_key=True),
            sa.Column("session_id", sa.String(64), sa.ForeignKey("login_sessions.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("spent", sa.Boolean(), nullable=False))
    if not inspector.has_table("email_actions"):
        op.create_table("email_actions",
            sa.Column("digest", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("purpose", sa.String(16), nullable=False),
            sa.Column("expires", sa.Integer(), nullable=False))
    if not inspector.has_table("auth_limits"):
        op.create_table("auth_limits",
            sa.Column("key", sa.String(64), primary_key=True),
            sa.Column("expires", sa.Integer(), nullable=False, index=True),
            sa.Column("attempts", sa.Integer(), nullable=False))


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT 1 FROM users WHERE deactivated_at IS NOT NULL OR verified_at IS NULL)")):
        raise RuntimeError("Downgrade would bypass account restrictions.")
    for table in ("auth_limits", "email_actions", "refresh_tokens", "login_sessions"):
        op.drop_table(table)
    op.drop_column("users", "deactivated_at")
    op.drop_column("users", "verified_at")
