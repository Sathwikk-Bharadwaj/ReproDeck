"""Project ORM model — one instrumented application and environment label (ADR-0007)."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

VALID_ENVIRONMENTS = ("local", "development", "test", "staging", "production")


class Project(Base):
    """Instrumented application scoped to one workspace and one environment label."""

    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint(
            "environment IN ('local', 'development', 'test', 'staging', 'production')",
            name="environment_valid",
        ),
        CheckConstraint("retention_days BETWEEN 1 AND 365", name="retention_days_range"),
        CheckConstraint("length(name) BETWEEN 1 AND 120", name="name_length"),
        Index("ix_projects_workspace_created", "workspace_id", text("created_at DESC")),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    environment: Mapped[str] = mapped_column(Text, nullable=False)
    allowed_origins: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    retention_days: Mapped[int] = mapped_column(Integer, nullable=False, server_default="30")
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
