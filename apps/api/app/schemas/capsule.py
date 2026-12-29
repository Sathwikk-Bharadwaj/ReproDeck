"""Pydantic schemas for Bug Capsules, investigation notes, and V1 share links."""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.ingest import EventOut, SequenceGapSummary

CapsuleSeverity = Literal["low", "medium", "high", "critical"]
CapsuleStatus = Literal["draft", "open", "investigating", "resolved", "wont_fix"]
CapsuleNoteType = Literal["observation", "hypothesis", "resolution"]


def _normalize_tags(tags: list[str]) -> list[str]:
    if len(tags) > 15:
        raise ValueError("At most 15 tags are allowed.")
    out: list[str] = []
    seen: set[str] = set()
    for raw in tags:
        cleaned = raw.strip().lower()[:32]
        if cleaned and cleaned not in seen:
            out.append(cleaned)
            seen.add(cleaned)
    return out


class CapsuleCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: uuid.UUID
    title: str = Field(min_length=1, max_length=200)
    summary: str | None = Field(default=None, max_length=2000)
    severity: CapsuleSeverity = "medium"
    status: Literal["draft", "open"] = "open"
    tags: list[str] = Field(default_factory=list)
    ticket_ref: str | None = Field(default=None, max_length=80)
    time_start: datetime | None = None
    time_end: datetime | None = None

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Title must not be blank.")
        return cleaned

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, value: list[str]) -> list[str]:
        return _normalize_tags(value)


class CapsuleUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    summary: str | None = Field(default=None, max_length=2000)
    severity: CapsuleSeverity | None = None
    status: CapsuleStatus | None = None
    tags: list[str] | None = None
    ticket_ref: str | None = Field(default=None, max_length=80)

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Title must not be blank.")
        return cleaned

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return _normalize_tags(value)


class CapsuleNoteCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    note_type: CapsuleNoteType = "observation"
    body: str = Field(min_length=1, max_length=4000)

    @field_validator("body")
    @classmethod
    def strip_body(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Note body must not be blank.")
        return cleaned


class CapsuleNoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    capsule_id: uuid.UUID
    author_id: uuid.UUID | None
    author_name: str | None = None
    note_type: str
    body: str
    created_at: datetime


class CapsuleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    project_name: str
    environment: str
    session_id: uuid.UUID | None
    original_session_ref: str
    session_deleted_at: datetime | None
    events_purged_at: datetime | None
    title: str
    summary: str | None
    severity: str
    status: str
    tags: list[str]
    ticket_ref: str | None
    time_start: datetime
    time_end: datetime
    seq_start: int | None
    seq_end: int | None
    completeness_status: str
    completeness_reasons: list[str]
    session_snapshot_json: dict[str, Any]
    created_by: uuid.UUID | None
    resolved_at: datetime | None
    created_at: datetime
    updated_at: datetime


class CapsuleDetailOut(CapsuleOut):
    session_unavailable: bool
    notes: list[CapsuleNoteOut]
    allowed_next_statuses: list[str]


class PaginatedCapsulesResponse(BaseModel):
    items: list[CapsuleOut]
    next_cursor: str | None
    has_more: bool


class CapsuleEventsResponse(BaseModel):
    items: list[EventOut]
    next_cursor: str | None
    has_more: bool
    sequence_gaps: SequenceGapSummary
    session_unavailable: bool


class ShareLinkCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expires_in_hours: int = Field(default=168, ge=1, le=720)


class ShareLinkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    capsule_id: uuid.UUID
    expires_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime


class ShareLinkCreatedResponse(BaseModel):
    link: ShareLinkOut
    token: str
    share_path: str
    notice: str = "Share link requires workspace sign-in. Copy now; the token is not shown again."
