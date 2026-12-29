"""Phase 3 ingestion: sessions, ingestion_batches, and events tables.

Revision ID: 0002_phase3_ingestion
Revises: 0001_phase2_backend_core
Create Date: 2026-12-29 14:43:00+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002_phase3_ingestion"
down_revision: str | None = "0001_phase2_backend_core"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("client_session_id", sa.Text(), nullable=False),
        sa.Column("sdk_version", sa.Text(), nullable=True),
        sa.Column("reported_environment", sa.Text(), nullable=True),
        sa.Column("user_agent_summary", sa.Text(), nullable=True),
        sa.Column("browser_family", sa.Text(), nullable=True),
        sa.Column("os_family", sa.Text(), nullable=True),
        sa.Column("viewport", sa.Text(), nullable=True),
        sa.Column("route_summary", sa.Text(), nullable=True),
        sa.Column("event_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("dropped_events_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("rejected_events_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("completeness_status", sa.Text(), nullable=False, server_default="complete"),
        sa.Column(
            "capture_warnings",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_event_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_sessions_project_id_projects",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "project_id", "client_session_id", name="uq_sessions_project_client_session"
        ),
        sa.CheckConstraint(
            "completeness_status IN ('complete', 'partial', 'unknown')",
            name="ck_sessions_completeness_status_valid",
        ),
        sa.CheckConstraint("event_count >= 0", name="ck_sessions_event_count_nonneg"),
        sa.CheckConstraint("error_count >= 0", name="ck_sessions_error_count_nonneg"),
        sa.CheckConstraint("dropped_events_count >= 0", name="ck_sessions_dropped_events_nonneg"),
        sa.CheckConstraint("rejected_events_count >= 0", name="ck_sessions_rejected_events_nonneg"),
    )
    op.create_index(
        "ix_sessions_project_last_event",
        "sessions",
        ["project_id", sa.text("last_event_at DESC"), sa.text("id DESC")],
    )

    op.create_table(
        "ingestion_batches",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("client_batch_id", sa.Text(), nullable=True),
        sa.Column("sdk_version", sa.Text(), nullable=False),
        sa.Column("accepted_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("duplicate_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("rejected_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_ingestion_batches_project_id_projects",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["sessions.id"],
            name="fk_ingestion_batches_session_id_sessions",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint("accepted_count >= 0", name="ck_ingestion_batches_accepted_nonneg"),
        sa.CheckConstraint("duplicate_count >= 0", name="ck_ingestion_batches_duplicate_nonneg"),
        sa.CheckConstraint("rejected_count >= 0", name="ck_ingestion_batches_rejected_nonneg"),
    )
    op.create_index(
        "ix_ingestion_batches_project_received",
        "ingestion_batches",
        ["project_id", sa.text("received_at DESC")],
    )

    op.create_table(
        "events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("batch_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("client_event_id", sa.Text(), nullable=False),
        sa.Column("sequence_no", sa.Integer(), nullable=False),
        sa.Column("event_type", sa.Text(), nullable=False),
        sa.Column("payload_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("server_received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("timestamp_estimated", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("data_json", postgresql.JSONB(), nullable=False),
        sa.Column("route", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_events_project_id_projects",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["sessions.id"],
            name="fk_events_session_id_sessions",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["batch_id"],
            ["ingestion_batches.id"],
            name="fk_events_batch_id_ingestion_batches",
            ondelete="SET NULL",
        ),
        sa.UniqueConstraint("project_id", "client_event_id", name="uq_events_project_client_event"),
        sa.UniqueConstraint("session_id", "sequence_no", name="uq_events_session_sequence"),
        sa.CheckConstraint("sequence_no >= 1", name="ck_events_sequence_positive"),
        sa.CheckConstraint("payload_version = 1", name="ck_events_payload_version_v1"),
        sa.CheckConstraint(
            "event_type IN ('page.view', 'route.change', 'interaction.click', "
            "'console.error', 'window.error', 'promise.rejection', 'network.completed')",
            name="ck_events_event_type_valid",
        ),
    )
    op.create_index("ix_events_session_seq", "events", ["session_id", "sequence_no"])
    op.create_index(
        "ix_events_project_occurred",
        "events",
        ["project_id", sa.text("occurred_at DESC")],
    )
    op.create_index(
        "ix_events_session_type_seq",
        "events",
        ["session_id", "event_type", "sequence_no"],
    )


def downgrade() -> None:
    op.drop_index("ix_events_session_type_seq", table_name="events")
    op.drop_index("ix_events_project_occurred", table_name="events")
    op.drop_index("ix_events_session_seq", table_name="events")
    op.drop_table("events")
    op.drop_index("ix_ingestion_batches_project_received", table_name="ingestion_batches")
    op.drop_table("ingestion_batches")
    op.drop_index("ix_sessions_project_last_event", table_name="sessions")
    op.drop_table("sessions")
