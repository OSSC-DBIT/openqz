"""protected questions: assignments.protect_questions, attempts.protect_key / protection,
plain_questions (students who see them as plain text)

Revision ID: 0020
Revises: 0019
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "activity_assignments",
        sa.Column("protect_questions", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "attempts",
        sa.Column("protect_key", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column("attempts", sa.Column("protection", sa.String(length=10), nullable=True))
    op.create_table(
        "plain_questions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("assignment_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("added_by", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["assignment_id"],
            ["activity_assignments.id"],
            name="fk_plain_questions_assignment_id_activity_assignments",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["users.id"],
            name="fk_plain_questions_student_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["added_by"],
            ["users.id"],
            name="fk_plain_questions_added_by_users",
            ondelete="SET NULL",
        ),
        sa.UniqueConstraint(
            "assignment_id", "student_id", name="uq_plain_questions_assignment_student"
        ),
    )
    op.create_index(
        "ix_plain_questions_assignment_id", "plain_questions", ["assignment_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index("ix_plain_questions_assignment_id", table_name="plain_questions")
    op.drop_table("plain_questions")
    op.drop_column("attempts", "protection")
    op.drop_column("attempts", "protect_key")
    op.drop_column("activity_assignments", "protect_questions")
