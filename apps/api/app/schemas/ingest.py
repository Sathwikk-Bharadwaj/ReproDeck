"""Pydantic v2 ingestion envelope, canonical Event Schema v1, and query response DTOs."""

import re
import uuid
from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

EVENT_ID_RE = re.compile(r"^evt_[A-Za-z0-9_-]{8,64}$")
SESSION_ID_RE = re.compile(r"^ses_[A-Za-z0-9_-]{8,64}$")

EventTypeLiteral = Literal[
    "page.view",
    "route.change",
    "interaction.click",
    "console.error",
    "window.error",
    "promise.rejection",
    "network.completed",
]


class ClientContextIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    browser_family: str | None = Field(default=None, max_length=64)
    os_family: str | None = Field(default=None, max_length=64)
    viewport: str | None = Field(default=None, max_length=32)
    user_agent_summary: str | None = Field(default=None, max_length=128)


class IngestBatchEnvelope(BaseModel):
    """Outer envelope validated before individual events so malformed events stay isolated."""

    model_config = ConfigDict(extra="forbid")

    session_id: str
    sdk_version: str = Field(min_length=1, max_length=32)
    environment: str | None = Field(default=None, max_length=32)
    batch_id: str | None = Field(default=None, max_length=80)
    dropped_events_count: int = Field(default=0, ge=0, le=1_000_000)
    client_context: ClientContextIn | None = None
    # Kept intentionally untyped per ADR-0005 so one bad event does not 422 the whole batch.
    events: list[Any]

    @field_validator("session_id")
    @classmethod
    def validate_session_id(cls, value: str) -> str:
        if not SESSION_ID_RE.match(value):
            raise ValueError("session_id must match ^ses_[A-Za-z0-9_-]{8,64}$.")
        return value


# --- Strict Event Schema v1 data payloads (extra="forbid" blocks headers/cookies/bodies) ---


class PageViewData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    route: str = Field(min_length=1, max_length=512)
    referrer_category: Literal["none", "same_origin", "external"] | None = None


class RouteChangeData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    from_route: str = Field(max_length=512)
    to_route: str = Field(min_length=1, max_length=512)
    trigger: Literal["push", "replace", "popstate", "hash"] | None = None


class InteractionClickData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    selector: str = Field(min_length=1, max_length=256)
    element_id: str | None = Field(default=None, max_length=128)
    tag_name: str | None = Field(default=None, max_length=32)
    route: str = Field(min_length=1, max_length=512)


class ConsoleErrorData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    error_type: str = Field(min_length=1, max_length=128)
    message: str
    stack_summary: str | None = None
    stack_truncated: bool = False
    redacted: bool = False


class WindowErrorData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    error_type: str = Field(min_length=1, max_length=128)
    message: str
    filename_origin: str | None = Field(default=None, max_length=512)
    line_no: int | None = Field(default=None, ge=0)
    col_no: int | None = Field(default=None, ge=0)
    stack_summary: str | None = None
    stack_truncated: bool = False
    redacted: bool = False


class PromiseRejectionData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    error_type: str = Field(min_length=1, max_length=128)
    message: str
    stack_summary: str | None = None
    stack_truncated: bool = False
    redacted: bool = False


class NetworkCompletedData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]
    url: str = Field(min_length=1, max_length=2048)
    status: int = Field(ge=0, le=599)
    duration_ms: int = Field(ge=0, le=600_000)
    request_id: str | None = Field(default=None, max_length=128)
    transport: Literal["fetch", "xhr"] | None = None


EVENT_DATA_MODELS: dict[str, type[BaseModel]] = {
    "page.view": PageViewData,
    "route.change": RouteChangeData,
    "interaction.click": InteractionClickData,
    "console.error": ConsoleErrorData,
    "window.error": WindowErrorData,
    "promise.rejection": PromiseRejectionData,
    "network.completed": NetworkCompletedData,
}


def parse_utc_timestamp(raw: Any) -> datetime | None:
    if raw is None:
        return None
    if not isinstance(raw, str):
        raise ValueError("occurred_at must be an ISO 8601 UTC string or null.")
    parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("occurred_at must include timezone offset or Z.")
    return parsed.astimezone(UTC)


class IngestEventError(BaseModel):
    index: int
    event_id: str | None = None
    field: str
    reason: str


class IngestBatchResponse(BaseModel):
    batch_id: str
    accepted: int
    duplicates: int
    rejected: int
    warnings: list[str]
    errors: list[IngestEventError]
    server_received_at: datetime


class SequenceGapSummary(BaseModel):
    missing_count: int
    missing_sample: list[int]


class SessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    client_session_id: str
    sdk_version: str | None
    reported_environment: str | None
    user_agent_summary: str | None
    browser_family: str | None
    os_family: str | None
    viewport: str | None
    route_summary: str | None
    event_count: int
    error_count: int
    dropped_events_count: int
    rejected_events_count: int
    completeness_status: str
    capture_warnings: list[str]
    started_at: datetime
    last_event_at: datetime
    ended_at: datetime | None
    created_at: datetime


class SessionDetailOut(SessionOut):
    sequence_gaps: SequenceGapSummary


class EventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    session_id: uuid.UUID
    batch_id: uuid.UUID | None
    client_event_id: str
    sequence_no: int
    event_type: str
    payload_version: int
    occurred_at: datetime
    server_received_at: datetime
    timestamp_estimated: bool
    route: str | None
    data_json: dict[str, Any]


class PaginatedSessionsResponse(BaseModel):
    items: list[SessionOut]
    next_cursor: str | None
    has_more: bool


class PaginatedEventsResponse(BaseModel):
    items: list[EventOut]
    next_cursor: str | None
    has_more: bool
    sequence_gaps: SequenceGapSummary
