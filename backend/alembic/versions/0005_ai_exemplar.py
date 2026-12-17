"""Keep AI-generated example answers with their evaluations."""
from alembic import op
import sqlalchemy as sa

revision = "0005_ai_exemplar"
down_revision = "0004_camera_phone"
table = "interview_answer_evaluations"


def upgrade():
    columns = sa.inspect(op.get_bind()).get_columns(table)
    if not any(c["name"] == "better_answer" for c in columns):
        op.add_column(table, sa.Column("better_answer", sa.Text()))


def downgrade():
    op.drop_column(table, "better_answer")
