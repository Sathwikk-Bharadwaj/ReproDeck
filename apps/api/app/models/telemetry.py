"""ORM models for browser sessions, ingestion batches, and ordered normalized events."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

VALID_EVENT_TYPES = (
    "page.view",
    "route.change",
    "interaction.click",
    "console.error",
    "window.error",
    "promise.rejection",
    "network.completed",
)

ERROR_EVENT_TYPES = frozenset({"console.error", "window.error", "promise.rejection"})


class BrowserSession(Base):
    """Grouped browser tab activity scoped to one project (ADR-0003, ADR-0008)."""

    __tablename__ = "sessions"
    __table_args__ = (
        UniqueConstraint(
            "project_id", "client_session_id", name="uq_sessions_project_client_session"
        ),
        CheckConstraint(
            "completeness_status IN ('complete', 'partial', 'unknown')",
            name="completeness_status_valid",
        ),
        CheckConstraint("event_count >= 0", name="event_count_nonneg"),
        CheckConstraint("error_count >= 0", name="error_count_nonneg"),
        CheckConstraint("dropped_events_count >= 0", name="dropped_events_nonneg"),
        CheckConstraint("rejected_events_count >= 0", name="rejected_events_nonneg"),
        Index(
            "ix_sessions_project_last_event",
            "project_id",
            text("last_event_at DESC"),
            text("id DESC"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    client_session_id: Mapped[str] = mapped_column(Text, nullable=False)
    sdk_version: Mapped[str | None] = mapped_column(Text, nullable=True)
    reported_environment: Mapped[str | None] = mapped_column(Text, nullable=True)
    user_agent_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    browser_family: Mapped[str | None] = mapped_column(Text, nullable=True)
    os_family: Mapped[str | None] = mapped_column(Text, nullable=True)
    viewport: Mapped[str | None] = mapped_column(Text, nullable=True)
    route_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    event_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    error_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    dropped_events_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    rejected_events_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    completeness_status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="complete"
    )
    capture_warnings: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_event_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class IngestionBatch(Base):
    """Per-request ingestion tracking for health metrics, gaps, and SDK version breakdown."""

    __tablename__ = "ingestion_batches"
    __table_args__ = (
        CheckConstraint("accepted_count >= 0", name="accepted_nonneg"),
        CheckConstraint("duplicate_count >= 0", name="duplicate_nonneg"),
        CheckConstraint("rejected_count >= 0", name="rejected_nonneg"),
        Index(
            "ix_ingestion_batches_project_received",
            "project_id",
            text("received_at DESC"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False
    )
    client_batch_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    sdk_version: Mapped[str] = mapped_column(Text, nullable=False)
    accepted_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    duplicate_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    rejected_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Event(Base):
    """Single normalized, sanitized, schema-versioned browser event."""

    __tablename__ = "events"
    __table_args__ = (
        UniqueConstraint("project_id", "client_event_id", name="uq_events_project_client_event"),
        UniqueConstraint("session_id", "sequence_no", name="uq_events_session_sequence"),
        CheckConstraint("sequence_no >= 1", name="sequence_positive"),
        CheckConstraint("payload_version = 1", name="payload_version_v1"),
        CheckConstraint(
            "event_type IN ('page.view', 'route.change', 'interaction.click', "
            "'console.error', 'window.error', 'promise.rejection', 'network.completed')",
            name="event_type_valid",
        ),
        Index("ix_events_session_seq", "session_id", "sequence_no"),
        Index("ix_events_project_occurred", "project_id", text("occurred_at DESC")),
        Index("ix_events_session_type_seq", "session_id", "event_type", "sequence_no"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False
    )
    batch_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("ingestion_batches.id", ondelete="SET NULL"),
        nullable=True,
    )
    client_event_id: Mapped[str] = mapped_column(Text, nullable=False)
    sequence_no: Mapped[int] = mapped_column(Integer, nullable=False)
    event_type: Mapped[str] = mapped_column(Text, nullable=False)
    payload_version: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    server_received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    timestamp_estimated: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    data_json: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    route: Mapped[str | None] = mapped_column(Text, nullable=True)
