"""Store post-practice ratings by sign type."""

import sqlalchemy as sa
from alembic import op

revision = "39c24fce8270"
down_revision = "f84d8650be32"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("study_runs", sa.Column("ratings_by_type", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("study_runs", "ratings_by_type")
