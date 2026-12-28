"""Liveness and readiness probe endpoints."""

from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.db.session import check_db_connection

router = APIRouter(prefix="/health", tags=["health"])


class LiveResponse(BaseModel):
    """Process liveness payload."""

    status: Literal["ok"]
    service: str
    timestamp: str


class ReadyResponse(BaseModel):
    """Readiness probe payload reflecting database reachability."""

    status: Literal["ready", "degraded"]
    database: Literal["ok", "unavailable"]
    timestamp: str
    reason: str | None = None


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


@router.get("/live", response_model=LiveResponse, summary="Process liveness check")
def health_live() -> LiveResponse:
    """Confirm the FastAPI process is running and able to serve requests."""
    return LiveResponse(
        status="ok",
        service="reprodeck-api",
        timestamp=_utc_now_iso(),
    )


@router.get(
    "/ready",
    response_model=ReadyResponse,
    responses={503: {"model": ReadyResponse}},
    summary="Readiness check including PostgreSQL connectivity",
)
def health_ready() -> ReadyResponse | JSONResponse:
    """Verify required backing dependencies (PostgreSQL) before routing traffic."""
    ok, reason = check_db_connection()
    payload = ReadyResponse(
        status="ready" if ok else "degraded",
        database="ok" if ok else "unavailable",
        timestamp=_utc_now_iso(),
        reason=reason,
    )
    if not ok:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=payload.model_dump(),
        )
    return payload
