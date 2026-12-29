"""Pydantic v2 request/response schemas for controlled Playwright replay."""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

ReplayAction = Literal["navigate", "click"]
ReplayRunStatus = Literal[
    "queued", "running", "completed", "diverged", "failed", "blocked", "timed_out"
]
ReplayStepStatus = Literal["passed", "failed", "blocked", "skipped"]


class ReplayStepInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: ReplayAction
    target: str = Field(min_length=1, max_length=240)
    source_event_seq: int | None = Field(default=None, ge=1)
    note: str | None = Field(default=None, max_length=240)


class ReplayPlanUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_url: str = Field(min_length=8, max_length=240)
    allowed_hosts: list[str] = Field(min_length=1, max_length=10)
    steps: list[ReplayStepInput] = Field(min_length=1, max_length=25)
    expected_error_signature: str | None = Field(default=None, max_length=240)


class ReplayPlanOut(BaseModel):
    id: uuid.UUID | None
    capsule_id: uuid.UUID
    project_id: uuid.UUID
    base_url: str
    allowed_hosts: list[str]
    steps: list[dict[str, Any]]
    expected_error_signature: str | None
    is_saved: bool
    worker_notice: str
    updated_at: datetime | None


class ReplayRunCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    timeout_ms: int | None = Field(default=None, ge=1000, le=30000)


class ReplayStepOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    step_no: int
    action: ReplayAction
    target: str
    status: ReplayStepStatus
    duration_ms: int | None
    error_message: str | None


class ReplayRunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    capsule_id: uuid.UUID
    plan_id: uuid.UUID | None
    project_id: uuid.UUID
    triggered_by: uuid.UUID | None
    status: ReplayRunStatus
    target_base_url: str
    allowed_hosts: list[str]
    timeout_ms: int
    reproduced_expected_error: bool
    observed_errors_json: list[dict[str, Any]]
    divergence_summary: str | None
    has_screenshot: bool
    worker_notice: str
    started_at: datetime | None
    finished_at: datetime | None
    created_at: datetime


class ReplayRunDetailOut(ReplayRunOut):
    steps: list[ReplayStepOut]
