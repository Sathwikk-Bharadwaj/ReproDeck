"""Event batch ingestion endpoint authenticated solely by scoped SDK write keys."""

import json
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.rate_limit import default_rate_limiter
from app.db.session import get_db
from app.schemas.ingest import IngestBatchEnvelope, IngestBatchResponse
from app.services import ingest_service

router = APIRouter(prefix="/ingest", tags=["ingest"])


@router.post("/events", response_model=IngestBatchResponse)
async def ingest_events(
    request: Request,
    response: Response,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> IngestBatchResponse:
    # 1. Enforce raw body size cap BEFORE parsing JSON to guard memory.
    raw_body = await request.body()
    if len(raw_body) > settings.ingest_max_body_bytes:
        raise AppError(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            code="PAYLOAD_TOO_LARGE",
            message=f"Request body exceeds maximum of {settings.ingest_max_body_bytes} bytes.",
        )

    # 2. Authenticate write-only SDK key and enforce per-project origin allowlist.
    sdk_key, project = ingest_service.authenticate_sdk_key(
        db,
        authorization_header=request.headers.get("authorization"),
        settings=settings,
    )
    ingest_service.verify_ingest_origin(request.headers.get("origin"), project)

    # 3. Rate limit per project + client IP (single-process MVP limiter).
    rate = default_rate_limiter.check(
        f"ingest:{project.id}:{get_client_ip(request)}",
        max_requests=120,
        window_seconds=60,
    )
    if not rate.allowed:
        raise AppError(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            code="RATE_LIMITED",
            message="Ingestion rate limit exceeded. Retry after backoff.",
            headers={"Retry-After": str(rate.retry_after_seconds)},
        )

    # 4. Parse JSON and validate outer envelope (individual events isolated inside service).
    try:
        parsed_json = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="INVALID_EVENT_BATCH",
            message="Request body must be valid UTF-8 JSON.",
        ) from exc

    try:
        envelope = IngestBatchEnvelope.model_validate(parsed_json)
    except ValidationError as exc:
        details = [
            {
                "field": ".".join(str(p) for p in err.get("loc", ())),
                "reason": str(err.get("type", "invalid")),
            }
            for err in exc.errors()
        ]
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="INVALID_EVENT_BATCH",
            message="Event batch envelope failed validation.",
            details=details,
        ) from exc

    result, status_code = ingest_service.ingest_batch(
        db,
        sdk_key=sdk_key,
        project=project,
        envelope=envelope,
        settings=settings,
    )
    response.status_code = status_code
    return result
