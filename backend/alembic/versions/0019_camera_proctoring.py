"""camera proctoring: assignments.require_camera and attempts.camera_ready

Revision ID: 0019
Revises: 0018
"""

import sqlalchemy as sa
from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "activity_assignments",
        sa.Column("require_camera", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("attempts", sa.Column("camera_ready", sa.Boolean(), nullable=True))


def downgrade() -> None:
    op.drop_column("attempts", "camera_ready")
    op.drop_column("activity_assignments", "require_camera")
