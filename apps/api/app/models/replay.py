"""ORM models for controlled Playwright replay plans, runs, and step outcomes."""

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

REPLAY_RUN_STATUSES = (
    "queued",
    "running",
    "completed",
    "diverged",
    "failed",
    "blocked",
    "timed_out",
)
REPLAY_STEP_ACTIONS = ("navigate", "click")
REPLAY_STEP_STATUSES = ("passed", "failed", "blocked", "skipped")

REPLAY_HONEST_NOTICE = (
    "Controlled Playwright reproduction attempt — not deterministic recreation "
    "of the original browser runtime."
)


class ReplayPlan(Base):
    """Editable, privacy-safe reproduction plan derived from a Bug Capsule (one per capsule)."""

    __tablename__ = "replay_plans"
    __table_args__ = (
        UniqueConstraint("capsule_id", name="uq_replay_plans_capsule_id"),
        Index("ix_replay_plans_project_id", "project_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    capsule_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("capsules.id", ondelete="CASCADE"), nullable=False
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    base_url: Mapped[str] = mapped_column(Text, nullable=False)
    allowed_hosts: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    steps_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    expected_error_signature: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class ReplayRun(Base):
    """Single isolated worker attempt to reproduce a capsule's replay plan."""

    __tablename__ = "replay_runs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'running', 'completed', 'diverged', "
            "'failed', 'blocked', 'timed_out')",
            name="status_valid",
        ),
        CheckConstraint("timeout_ms BETWEEN 1000 AND 30000", name="timeout_range"),
        Index(
            "ix_replay_runs_capsule_created",
            "capsule_id",
            text("created_at DESC"),
            text("id DESC"),
        ),
        Index("ix_replay_runs_project_id", "project_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    capsule_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("capsules.id", ondelete="CASCADE"), nullable=False
    )
    plan_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("replay_plans.id", ondelete="SET NULL"), nullable=True
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    triggered_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="queued")
    target_base_url: Mapped[str] = mapped_column(Text, nullable=False)
    allowed_hosts: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    timeout_ms: Mapped[int] = mapped_column(Integer, nullable=False, server_default="20000")
    reproduced_expected_error: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    observed_errors_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    divergence_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    has_screenshot: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    worker_notice: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=REPLAY_HONEST_NOTICE
    )
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class ReplayStep(Base):
    """Per-step execution result for a controlled replay run."""

    __tablename__ = "replay_steps"
    __table_args__ = (
        CheckConstraint("step_no >= 1", name="step_no_positive"),
        CheckConstraint("action IN ('navigate', 'click')", name="action_valid"),
        CheckConstraint(
            "status IN ('passed', 'failed', 'blocked', 'skipped')",
            name="status_valid",
        ),
        UniqueConstraint("run_id", "step_no", name="uq_replay_steps_run_step_no"),
        Index("ix_replay_steps_run_step_no", "run_id", "step_no"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("replay_runs.id", ondelete="CASCADE"), nullable=False
    )
    step_no: Mapped[int] = mapped_column(Integer, nullable=False)
    action: Mapped[str] = mapped_column(Text, nullable=False)
    target: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
