"""Academic classification, optional progress sharing and adviser assignments."""
import sqlalchemy as sa
from alembic import op
from app.models.placement import fields, links

revision = "0014_placement"
down_revision = "0013_organizations"
branch_labels = depends_on = None


def upgrade():
    bind = op.get_bind()
    for name in ("org_cohorts", "org_memberships"):
        existing = {col["name"] for col in sa.inspect(bind).get_columns(name)}
        for column in fields(name):
            if column.name not in existing:
                op.add_column(name, column)
    metadata = sa.MetaData()
    sa.Table("org_memberships", metadata, sa.Column("organization_id", sa.Integer), sa.Column("id", sa.Integer))
    links(metadata).create(bind, checkfirst=True)


def downgrade():
    op.drop_table("org_mentoring")
    for name in ("org_cohorts", "org_memberships"):
        for column in fields(name):
            op.drop_column(name, column.name)
