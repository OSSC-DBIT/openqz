"""pre-quiz checklist: attempts.checklist_accepted_at and dnd_confirmed

Revision ID: 0018
Revises: 0017
"""

import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "attempts", sa.Column("checklist_accepted_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("attempts", sa.Column("dnd_confirmed", sa.Boolean(), nullable=True))


def downgrade() -> None:
    op.drop_column("attempts", "dnd_confirmed")
    op.drop_column("attempts", "checklist_accepted_at")
