"""Tenant-scoped organization data, independent of personal documents."""
import sqlalchemy as sa
from alembic import op
from app.models.organization_schema_v1 import tables

revision = "0013_organizations"
down_revision = "0012_usage"
branch_labels = depends_on = None


def definitions():
    metadata = sa.MetaData()
    sa.Table("users", metadata, sa.Column("id", sa.Integer, primary_key=True))
    return tables(metadata)


def upgrade():
    for table in definitions():
        table.create(op.get_bind(), checkfirst=True)


def downgrade():
    for table in reversed(definitions()):
        table.drop(op.get_bind(), checkfirst=True)
