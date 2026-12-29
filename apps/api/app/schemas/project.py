"""Project creation, update, and response schemas (ADR-0007)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.csrf import normalize_origin

ProjectEnvironment = Literal["local", "development", "test", "staging", "production"]


def _validate_origins(origins: list[str]) -> list[str]:
    if len(origins) > 20:
        raise ValueError("At most 20 allowed origins may be configured per project.")
    normalized: list[str] = []
    seen: set[str] = set()
    for raw in origins:
        cleaned = normalize_origin(raw)
        if cleaned is None:
            raise ValueError(
                f"Invalid origin '{raw}'. Use an exact http(s) origin without wildcards or paths."
            )
        if cleaned not in seen:
            normalized.append(cleaned)
            seen.add(cleaned)
    return normalized


class ProjectCreateRequest(BaseModel):
    """Create a new instrumented application project."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    environment: ProjectEnvironment
    workspace_id: uuid.UUID | None = None
    allowed_origins: list[str] = Field(default_factory=list)
    retention_days: int = Field(default=30, ge=1, le=365)

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Project name must not be blank.")
        return cleaned

    @field_validator("allowed_origins")
    @classmethod
    def validate_allowed_origins(cls, value: list[str]) -> list[str]:
        return _validate_origins(value)


class ProjectUpdateRequest(BaseModel):
    """Rename, reconfigure origins/retention, or archive/unarchive a project."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=120)
    allowed_origins: list[str] | None = None
    retention_days: int | None = Field(default=None, ge=1, le=365)
    archived: bool | None = None

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Project name must not be blank.")
        return cleaned

    @field_validator("allowed_origins")
    @classmethod
    def validate_allowed_origins(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return _validate_origins(value)


class ProjectOut(BaseModel):
    """Project detail response."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    name: str
    environment: str
    allowed_origins: list[str]
    retention_days: int
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime
