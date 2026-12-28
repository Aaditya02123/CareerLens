"""Private company announcements and membership-bound drive progress."""
import sqlalchemy as sa
from app.core.database import Base


def definitions(meta):
    def oid():
        return sa.Column("organization_id", sa.Integer, sa.ForeignKey("organizations.id"), nullable=False)

    def key(name, target):
        return sa.ForeignKeyConstraint(["organization_id", name], [target+".organization_id",target+".id"],
                                       ondelete="CASCADE")

    campaigns = sa.Table("org_campaigns", meta, sa.Column("id", sa.Integer, primary_key=True), oid(),
        sa.Column("spec", sa.JSON, nullable=False), sa.Column("published", sa.BigInteger),
        sa.Column("closed", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.UniqueConstraint("organization_id", "id"))
    targets = sa.Table("org_campaign_targets", meta, oid(),
        sa.Column("campaign_id", sa.Integer, primary_key=True), key("campaign_id","org_campaigns"),
        sa.Column("cohort_id", sa.Integer, primary_key=True), key("cohort_id","org_cohorts"))
    progress = sa.Table("org_campaign_progress", meta, oid(),
        sa.Column("campaign_id", sa.Integer, primary_key=True), key("campaign_id","org_campaigns"),
        sa.Column("member_id", sa.Integer, primary_key=True), key("member_id","org_memberships"),
        sa.Column("completed", sa.JSON, nullable=False, default=list),
        sa.Column("attempts", sa.JSON, nullable=False, default=list),
        sa.Column("outcome", sa.String(40)), sa.Column("source", sa.String(250)))
    return campaigns, targets, progress


campaigns, targets, progress = definitions(Base.metadata)
