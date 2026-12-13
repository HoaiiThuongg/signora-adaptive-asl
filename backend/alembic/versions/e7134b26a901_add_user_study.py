"""Add participant access and study logs."""

from alembic import op
import sqlalchemy as sa

revision = "e7134b26a901"
down_revision = "c4d8e5f701ab"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "study_participants",
        sa.Column("code", sa.String(32), primary_key=True),
        sa.Column("access_digest", sa.String(64), nullable=False, unique=True),
    )
    op.create_table(
        "study_runs",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("participant_code", sa.String(32), sa.ForeignKey("study_participants.code"), nullable=False),
        sa.Column("run_order", sa.Integer, nullable=False),
        sa.Column("condition", sa.String(10), nullable=False),
        sa.Column("sign_set", sa.String(10), nullable=False),
        sa.Column("item_ids", sa.JSON, nullable=False),
        sa.Column("started_at", sa.DateTime),
        sa.Column("ended_at", sa.DateTime),
        sa.Column("helpfulness", sa.Integer),
        sa.Column("revision", sa.Integer, nullable=False),
        sa.Column("item_index", sa.Integer, nullable=False),
        sa.Column("valid_count", sa.Integer, nullable=False),
        sa.Column("history", sa.JSON, nullable=False),
        sa.UniqueConstraint("participant_code", "run_order"),
        sa.UniqueConstraint("participant_code", "condition"),
    )
    op.create_table(
        "study_attempts",
        sa.Column("client_id", sa.String(36), primary_key=True),
        sa.Column("run_id", sa.Integer, sa.ForeignKey("study_runs.id"), nullable=False),
        sa.Column("sequence", sa.Integer, nullable=False),
        sa.Column("item_id", sa.Integer, sa.ForeignKey("lesson_items.id"), nullable=False),
        sa.Column("valid_number", sa.Integer),
        sa.Column("result", sa.JSON, nullable=False),
        sa.Column("created_at", sa.DateTime, server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("run_id", "sequence"),
    )


def downgrade():
    op.drop_table("study_attempts")
    op.drop_table("study_runs")
    op.drop_table("study_participants")
