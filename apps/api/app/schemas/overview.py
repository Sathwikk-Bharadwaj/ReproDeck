"""Overview dashboard metrics schemas (real PostgreSQL aggregates, Phase 5 scope)."""

import uuid
from datetime import datetime

from pydantic import BaseModel


class ProjectHealthItem(BaseModel):
    id: uuid.UUID
    name: str
    environment: str
    last_event_at: datetime | None
    sessions_24h: int
    errors_24h: int
    connected: bool


class TopErrorItem(BaseModel):
    event_type: str
    error_type: str
    count: int


class OverviewResponse(BaseModel):
    sessions_last_24h: int
    ingestion_rejected_last_24h: int
    active_projects_count: int
    connected_projects_count: int
    projects_health: list[ProjectHealthItem]
    top_error_types: list[TopErrorItem]
