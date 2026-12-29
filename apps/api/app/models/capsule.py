"""ORM models for Bug Capsules, investigation notes, and authenticated share links."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

CAPSULE_SEVERITIES = ("low", "medium", "high", "critical")
CAPSULE_STATUSES = ("draft", "open", "investigating", "resolved", "wont_fix")
CAPSULE_NOTE_TYPES = ("observation", "hypothesis", "resolution")


class Capsule(Base):
    """Investigation package referencing a session window (survives raw session deletion)."""

    __tablename__ = "capsules"
    __table_args__ = (
        CheckConstraint("severity IN ('low', 'medium', 'high', 'critical')", name="severity_valid"),
        CheckConstraint(
            "status IN ('draft', 'open', 'investigating', 'resolved', 'wont_fix')",
            name="status_valid",
        ),
        CheckConstraint(
            "completeness_status IN ('complete', 'partial', 'unknown')",
            name="completeness_status_valid",
        ),
        CheckConstraint("time_end >= time_start", name="window_ordered"),
        CheckConstraint("length(title) BETWEEN 1 AND 200", name="title_length"),
        Index(
            "ix_capsules_project_created",
            "project_id",
            text("created_at DESC"),
            text("id DESC"),
        ),
        Index("ix_capsules_session_id", "session_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    # Nullable ON DELETE SET NULL preserves audit trail & notes when a raw session is deleted.
    session_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("sessions.id", ondelete="SET NULL"), nullable=True
    )
    original_session_ref: Mapped[str] = mapped_column(Text, nullable=False)
    session_deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    events_purged_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    severity: Mapped[str] = mapped_column(Text, nullable=False, server_default="medium")
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="open")
    tags: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    ticket_ref: Mapped[str | None] = mapped_column(Text, nullable=True)
    time_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    time_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    seq_start: Mapped[int | None] = mapped_column(Integer, nullable=True)
    seq_end: Mapped[int | None] = mapped_column(Integer, nullable=True)
    completeness_status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="complete"
    )
    completeness_reasons: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    session_snapshot_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class CapsuleNote(Base):
    """Developer note explicitly tagged as recorded observation, hypothesis, or resolution."""

    __tablename__ = "capsule_notes"
    __table_args__ = (
        CheckConstraint(
            "note_type IN ('observation', 'hypothesis', 'resolution')",
            name="note_type_valid",
        ),
        CheckConstraint("length(body) BETWEEN 1 AND 4000", name="body_length"),
        Index("ix_capsule_notes_capsule_created", "capsule_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    capsule_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("capsules.id", ondelete="CASCADE"), nullable=False
    )
    author_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    note_type: Mapped[str] = mapped_column(Text, nullable=False, server_default="observation")
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class CapsuleShareLink(Base):
    """Authenticated internal share link token (stored hashed, never public anonymous)."""

    __tablename__ = "capsule_share_links"
    __table_args__ = (Index("ix_capsule_share_links_capsule_id", "capsule_id"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    capsule_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("capsules.id", ondelete="CASCADE"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
