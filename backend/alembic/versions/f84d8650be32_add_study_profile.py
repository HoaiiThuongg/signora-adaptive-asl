"""Store study enrollment and optional usability survey."""

import sqlalchemy as sa
from alembic import op

revision = "f84d8650be32"
down_revision = "e7134b26a901"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("study_participants", sa.Column("profile", sa.JSON(), nullable=True))
    op.add_column("study_participants", sa.Column("questionnaire", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("study_participants", "questionnaire")
    op.drop_column("study_participants", "profile")
