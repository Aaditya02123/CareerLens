"""Add phone detection to the existing proctor event log."""
from alembic import op

revision = "0004_camera_phone"
down_revision = "0003_interview_evidence"


def upgrade():
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TYPE proctoring_event_type ADD VALUE IF NOT EXISTS 'PHONE_DETECTED'")


def downgrade():
    # PostgreSQL cannot drop one enum label without rebuilding the type.
    # Keep historical events intact.
    pass
