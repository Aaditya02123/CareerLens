"""Frozen Core table definitions shared with revision 0013. Extend via a new revision."""
import sqlalchemy as sa

ROLES = ("organization_admin", "placement_officer", "mentor", "candidate")


def tables(metadata):
    def key():
        return sa.Column("id", sa.Integer, primary_key=True)

    def name():
        return sa.Column("name", sa.String(120), nullable=False)

    def tenant():
        return sa.Column("organization_id", sa.Integer, sa.ForeignKey("organizations.id"), nullable=False)

    def scoped(field, target):
        return sa.ForeignKeyConstraint(["organization_id", field], [target+".organization_id", target+".id"],
                                       ondelete="CASCADE")

    def role():
        return sa.Column("role", sa.String(32), nullable=False), sa.CheckConstraint(f"role IN {ROLES}")

    def enrollment():
        return (sa.Column("cohort_id", sa.Integer), scoped("cohort_id", "org_cohorts"),
                sa.CheckConstraint("cohort_id IS NULL OR role = 'candidate'"))

    org = sa.Table("organizations", metadata, key(), name(),
                   sa.Column("kind", sa.String(32), nullable=False),
                   sa.Column("suspended", sa.Boolean, nullable=False, default=False))
    departments = sa.Table("org_departments", metadata, key(), tenant(), name(),
                           sa.UniqueConstraint("organization_id", "id"),
                           sa.UniqueConstraint("organization_id", "name"))
    cohorts = sa.Table("org_cohorts", metadata, key(), tenant(), name(),
                       sa.Column("department_id", sa.Integer, nullable=False),
                       scoped("department_id", "org_departments"),
                       sa.UniqueConstraint("organization_id", "id"),
                       sa.UniqueConstraint("organization_id", "department_id", "name"))
    members = sa.Table("org_memberships", metadata, key(), tenant(),
                       sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"),
                                 nullable=False, index=True),
                       *role(), *enrollment(),
                       sa.UniqueConstraint("organization_id", "user_id"),
                       sa.UniqueConstraint("organization_id", "id"))
    invitations = sa.Table("org_invitations", metadata, key(), tenant(),
                           sa.Column("email", sa.String(320), nullable=False, index=True),
                           sa.Column("inviter_id", sa.Integer, nullable=False),
                           scoped("inviter_id", "org_memberships"), *role(), *enrollment(),
                           sa.Column("expires", sa.BigInteger, nullable=False, index=True),
                           sa.UniqueConstraint("organization_id", "email"))
    reviews = sa.Table("org_reviews", metadata, key(), tenant(),
                       sa.Column("candidate_id", sa.Integer, nullable=False),
                       sa.Column("mentor_id", sa.Integer, nullable=False),
                       scoped("candidate_id", "org_memberships"), scoped("mentor_id", "org_memberships"),
                       sa.CheckConstraint("candidate_id <> mentor_id"),
                       sa.Column("prompt", sa.Text, nullable=False),
                       sa.Column("submission", sa.Text), sa.Column("feedback", sa.Text))
    drives = sa.Table("org_drives", metadata, key(), tenant(), name(),
                      sa.Column("cohort_id", sa.Integer, nullable=False), scoped("cohort_id", "org_cohorts"),
                      sa.Column("details", sa.Text, nullable=False))
    audit = sa.Table("org_audit", metadata, key(), tenant(),
                     sa.Column("actor", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL")),
                     sa.Column("event", sa.String(90), nullable=False),
                     sa.Column("target", sa.Integer, nullable=False),
                     sa.Column("at", sa.BigInteger, nullable=False),
                     sa.Index("ix_org_history", "organization_id", "id"))
    return org, departments, cohorts, members, invitations, reviews, drives, audit
