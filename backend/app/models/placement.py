"""Additive placement schema. The original organization schema remains frozen."""
import sqlalchemy as sa
from app.models.organization import cohorts, members


def fields(table):
    if table == "org_cohorts":
        return [sa.Column(k, sa.String(80)) for k in ("batch", "semester", "branch")]
    return [sa.Column(k, sa.Boolean, nullable=False, server_default=sa.false())
            for k in ("share_progress", "support_requested")]


def links(metadata):
    return sa.Table("org_mentoring", metadata,
        sa.Column("organization_id", sa.Integer, nullable=False),
        sa.Column("candidate_id", sa.Integer, primary_key=True),
        sa.Column("mentor_id", sa.Integer, nullable=False),
        *(sa.ForeignKeyConstraint(["organization_id", key],
          ["org_memberships.organization_id", "org_memberships.id"], ondelete="CASCADE")
          for key in ("candidate_id", "mentor_id")),
        sa.CheckConstraint("candidate_id <> mentor_id"),
        sa.Index("ix_mentoring_scope", "organization_id", "mentor_id"))


for table in (cohorts, members):
    for column in fields(table.name):
        table.append_column(column)
mentoring = links(members.metadata)
