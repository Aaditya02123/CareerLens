"""Frozen table definitions for revision 0017."""
import sqlalchemy as sa


def tables(meta):
    def key():
        return sa.Column("id", sa.Integer, primary_key=True)

    def tenant():
        return sa.Column("organization_id", sa.Integer, sa.ForeignKey("organizations.id"))

    versions = sa.Table("coding_versions", meta, key(), tenant(),
        sa.Column("family", sa.String(32), nullable=False),
        sa.Column("revision", sa.Integer, nullable=False),
        sa.Column("statement", sa.JSON, nullable=False),
        sa.Column("suite", sa.JSON, nullable=False),
        sa.Column("solutions", sa.JSON, nullable=False),
        sa.Column("verified", sa.JSON, nullable=False),
        sa.Column("published", sa.Boolean, nullable=False),
        sa.Column("created", sa.BigInteger, nullable=False),
        sa.UniqueConstraint("family", "revision"), sa.UniqueConstraint("organization_id", "id"))

    work = sa.Table("coding_work", meta, key(), tenant(),
        sa.Column("version_id", sa.Integer, sa.ForeignKey("coding_versions.id"), nullable=False),
        sa.Column("member_id", sa.Integer),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("assigned", sa.BigInteger, nullable=False),
        sa.Column("result", sa.JSON),
        sa.Column("interview_id", sa.Integer, sa.ForeignKey("interview_execution_sessions.id", ondelete="SET NULL")),
        sa.ForeignKeyConstraint(["organization_id", "version_id"], ["coding_versions.organization_id", "coding_versions.id"]),
        sa.ForeignKeyConstraint(["organization_id", "member_id"], ["org_memberships.organization_id", "org_memberships.id"], ondelete="CASCADE"),
        sa.CheckConstraint("(organization_id IS NULL) = (member_id IS NULL)"),
        sa.UniqueConstraint("user_id", "version_id"))
    return versions, work
