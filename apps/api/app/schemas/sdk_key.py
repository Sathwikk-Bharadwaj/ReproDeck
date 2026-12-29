"""SDK write-key request and response schemas (raw key returned once only)."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class SdkKeyCreateRequest(BaseModel):
    """Issue a new scoped ingestion write key."""

    model_config = ConfigDict(extra="forbid")

    label: str = Field(min_length=1, max_length=80)

    @field_validator("label")
    @classmethod
    def strip_label(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Key label must not be blank.")
        return cleaned


class SdkKeyOut(BaseModel):
    """Public SDK key metadata (never includes raw_key or key_hash)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    label: str
    key_prefix: str
    last_used_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime


class SdkKeyCreatedResponse(BaseModel):
    """Returned exactly once upon creation or rotation so the user can copy the key."""

    key: SdkKeyOut
    raw_key: str
    notice: str = "Copy this write key now. It will not be shown again."
