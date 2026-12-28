"""Company announcements, target cohorts and per-member progress."""
import sqlalchemy as sa
from alembic import op
from app.models.campus import definitions

revision = "0015_company_drives"
down_revision = "0014_placement"
branch_labels = depends_on = None


def tables():
    meta = sa.MetaData()
    for name in ("organizations","org_cohorts","org_memberships"):
        sa.Table(name, meta, sa.Column("id", sa.Integer), sa.Column("organization_id", sa.Integer))
    return definitions(meta)


def upgrade():
    for table in tables():
        table.create(op.get_bind(), checkfirst=True)


def downgrade():
    for table in reversed(tables()):
        table.drop(op.get_bind(), checkfirst=True)
