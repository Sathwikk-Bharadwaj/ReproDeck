"""Phase 6 Bug Capsules & V1 share links: capsules, capsule_notes, capsule_share_links.

Revision ID: 0003_phase6_capsules
Revises: 0002_phase3_ingestion
Create Date: 2026-12-29 15:09:00+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_phase6_capsules"
down_revision: str | None = "0002_phase3_ingestion"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "capsules",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("original_session_ref", sa.Text(), nullable=False),
        sa.Column("session_deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("events_purged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("severity", sa.Text(), nullable=False, server_default="medium"),
        sa.Column("status", sa.Text(), nullable=False, server_default="open"),
        sa.Column(
            "tags",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("ticket_ref", sa.Text(), nullable=True),
        sa.Column("time_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("time_end", sa.DateTime(timezone=True), nullable=False),
        sa.Column("seq_start", sa.Integer(), nullable=True),
        sa.Column("seq_end", sa.Integer(), nullable=True),
        sa.Column("completeness_status", sa.Text(), nullable=False, server_default="complete"),
        sa.Column(
            "completeness_reasons",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "session_snapshot_json",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_capsules_project_id_projects",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["sessions.id"],
            name="fk_capsules_session_id_sessions",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_capsules_created_by_users",
            ondelete="SET NULL",
        ),
        sa.CheckConstraint(
            "severity IN ('low', 'medium', 'high', 'critical')", name="ck_capsules_severity_valid"
        ),
        sa.CheckConstraint(
            "status IN ('draft', 'open', 'investigating', 'resolved', 'wont_fix')",
            name="ck_capsules_status_valid",
        ),
        sa.CheckConstraint(
            "completeness_status IN ('complete', 'partial', 'unknown')",
            name="ck_capsules_completeness_status_valid",
        ),
        sa.CheckConstraint("time_end >= time_start", name="ck_capsules_window_ordered"),
        sa.CheckConstraint("length(title) BETWEEN 1 AND 200", name="ck_capsules_title_length"),
    )
    op.create_index(
        "ix_capsules_project_created",
        "capsules",
        ["project_id", sa.text("created_at DESC"), sa.text("id DESC")],
    )
    op.create_index("ix_capsules_session_id", "capsules", ["session_id"])

    op.create_table(
        "capsule_notes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("capsule_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("author_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("note_type", sa.Text(), nullable=False, server_default="observation"),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["capsule_id"],
            ["capsules.id"],
            name="fk_capsule_notes_capsule_id_capsules",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["author_id"],
            ["users.id"],
            name="fk_capsule_notes_author_id_users",
            ondelete="SET NULL",
        ),
        sa.CheckConstraint(
            "note_type IN ('observation', 'hypothesis', 'resolution')",
            name="ck_capsule_notes_note_type_valid",
        ),
        sa.CheckConstraint("length(body) BETWEEN 1 AND 4000", name="ck_capsule_notes_body_length"),
    )
    op.create_index(
        "ix_capsule_notes_capsule_created", "capsule_notes", ["capsule_id", "created_at"]
    )

    op.create_table(
        "capsule_share_links",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("capsule_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["capsule_id"],
            ["capsules.id"],
            name="fk_capsule_share_links_capsule_id_capsules",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_capsule_share_links_created_by_users",
            ondelete="SET NULL",
        ),
        sa.UniqueConstraint("token_hash", name="uq_capsule_share_links_token_hash"),
    )
    op.create_index("ix_capsule_share_links_capsule_id", "capsule_share_links", ["capsule_id"])


def downgrade() -> None:
    op.drop_index("ix_capsule_share_links_capsule_id", table_name="capsule_share_links")
    op.drop_table("capsule_share_links")
    op.drop_index("ix_capsule_notes_capsule_created", table_name="capsule_notes")
    op.drop_table("capsule_notes")
    op.drop_index("ix_capsules_session_id", table_name="capsules")
    op.drop_index("ix_capsules_project_created", table_name="capsules")
    op.drop_table("capsules")
