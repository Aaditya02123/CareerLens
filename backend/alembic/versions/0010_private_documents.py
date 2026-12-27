"""Private document versions, consent and durable cleanup."""
import sqlalchemy as sa
from alembic import op

revision = "0010_private_documents"
down_revision = "0009_auth_sessions"
branch_labels = depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    constraints = {c["name"] for c in inspector.get_unique_constraints("github_repo_dossiers")}
    if "uq_github_dossier_repo_commit" in constraints:
        op.drop_constraint("uq_github_dossier_repo_commit", "github_repo_dossiers", type_="unique")
    if "uq_dossier_resume_repo_commit" not in constraints:
        op.create_unique_constraint("uq_dossier_resume_repo_commit", "github_repo_dossiers",
                                    ["resume_id", "repo_full_name", "commit_sha"])
    columns = {col["name"] for col in inspector.get_columns("resumes")}
    if "storage_backend" not in columns:
        op.add_column("resumes", sa.Column("storage_backend", sa.String(24), nullable=False, server_default="local"))
    if "series" not in columns:
        op.add_column("resumes", sa.Column("series", sa.String(32), index=True))
    if "version" not in columns:
        op.add_column("resumes", sa.Column("version", sa.Integer(), nullable=False, server_default="1"))
    if not inspector.has_table("privacy_preferences"):
        op.create_table("privacy_preferences",
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("external_ai", sa.Boolean(), nullable=False),
            sa.Column("repository_ai", sa.Boolean(), nullable=False),
            sa.Column("audio", sa.Boolean(), nullable=False),
            sa.Column("updated", sa.Integer(), nullable=False),
            sa.Column("expires", sa.Integer(), nullable=False),
            sa.Column("retention_days", sa.Integer(), nullable=False))
    if not inspector.has_table("pending_removals"):
        op.create_table("pending_removals",
            sa.Column("key", sa.String(255), primary_key=True),
            sa.Column("provider", sa.String(24), primary_key=True),
            sa.Column("due", sa.Integer(), index=True, nullable=False))


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT 1 FROM resumes WHERE storage_backend <> 'local' OR series IS NOT NULL) OR EXISTS (SELECT 1 FROM pending_removals) OR EXISTS (SELECT 1 FROM privacy_preferences)")):
        raise RuntimeError("Resolve stored documents, consent and pending removals before downgrade.")
    op.create_unique_constraint("uq_github_dossier_repo_commit", "github_repo_dossiers", ["repo_full_name", "commit_sha"])
    op.drop_constraint("uq_dossier_resume_repo_commit", "github_repo_dossiers", type_="unique")
    op.drop_table("pending_removals")
    op.drop_table("privacy_preferences")
    for column in ("version", "series", "storage_backend"):
        op.drop_column("resumes", column)
