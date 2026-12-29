"""Ingestion pipeline: key auth, origin check, partial validation, redaction, idempotency."""

import json
import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import status
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.csrf import normalize_origin
from app.core.errors import AppError
from app.core.security import hash_secret_token
from app.models.project import Project
from app.models.sdk_key import SdkKey
from app.repositories import sdk_key_repo, telemetry_repo
from app.repositories.telemetry_repo import PreparedEvent
from app.schemas.ingest import (
    EVENT_DATA_MODELS,
    EVENT_ID_RE,
    IngestBatchEnvelope,
    IngestBatchResponse,
    IngestEventError,
    parse_utc_timestamp,
)
from app.services.redaction import MAX_MESSAGE_LENGTH, MAX_STACK_LENGTH, redact_text, redact_url

logger = logging.getLogger("reprodeck.ingest")

_FUTURE_SKEW_THRESHOLD = timedelta(minutes=5)


def authenticate_sdk_key(
    db: Session,
    *,
    authorization_header: str | None,
    settings: Settings,
) -> tuple[SdkKey, Project]:
    """Authenticate write-only Bearer SDK key and reject missing/invalid/revoked keys."""
    if not authorization_header or not authorization_header.startswith("Bearer "):
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="INVALID_SDK_KEY",
            message="Missing or invalid SDK write key.",
        )

    raw_key = authorization_header.removeprefix("Bearer ").strip()
    if not raw_key.startswith("rdk_"):
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="INVALID_SDK_KEY",
            message="Missing or invalid SDK write key.",
        )

    key_hash = hash_secret_token(raw_key, settings.key_hash_pepper)
    sdk_key = sdk_key_repo.get_active_by_hash(db, key_hash=key_hash)
    if sdk_key is None:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="INVALID_SDK_KEY",
            message="SDK write key is invalid or has been revoked.",
        )

    project = db.get(Project, sdk_key.project_id)
    if project is None or project.archived_at is not None:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="PROJECT_UNAVAILABLE",
            message="Target project is archived or unavailable.",
        )
    return sdk_key, project


def verify_ingest_origin(origin_header: str | None, project: Project) -> None:
    """Enforce per-project origin allowlist when configured on browser requests."""
    if not origin_header or not project.allowed_origins:
        return
    normalized = normalize_origin(origin_header)
    if normalized is None or normalized not in project.allowed_origins:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="ORIGIN_NOT_ALLOWED",
            message="Request origin is not in this project's allowed_origins.",
        )


def _sanitize_event_data(
    event_type: str,
    validated: dict[str, Any],
) -> tuple[dict[str, Any], bool]:
    """Apply defense-in-depth URL stripping, secret redaction, and safe length truncation."""
    data = dict(validated)
    redacted_any = False

    for url_field in ("route", "from_route", "to_route", "url", "filename_origin"):
        raw = data.get(url_field)
        if isinstance(raw, str):
            clean, was_redacted = redact_url(raw)
            data[url_field] = clean
            redacted_any = redacted_any or was_redacted

    if event_type in {"console.error", "window.error", "promise.rejection"}:
        msg, msg_redacted, _ = redact_text(str(data["message"]), max_length=MAX_MESSAGE_LENGTH)
        data["message"] = msg
        redacted_any = redacted_any or msg_redacted

        stack = data.get("stack_summary")
        if isinstance(stack, str):
            clean_stack, stk_redacted, stk_truncated = redact_text(
                stack, max_length=MAX_STACK_LENGTH
            )
            data["stack_summary"] = clean_stack
            data["stack_truncated"] = bool(data.get("stack_truncated") or stk_truncated)
            redacted_any = redacted_any or stk_redacted

        data["redacted"] = bool(data.get("redacted") or redacted_any)

    return data, redacted_any


def _validate_single_event(
    index: int,
    raw_event: Any,
    *,
    server_now: datetime,
    max_data_bytes: int,
) -> tuple[PreparedEvent | None, IngestEventError | None, bool]:
    """Validate and sanitize one event dict; returns (prepared, error, clock_skewed)."""
    if not isinstance(raw_event, dict):
        return None, IngestEventError(index=index, field="event", reason="must_be_object"), False

    event_id = raw_event.get("event_id")
    event_id_str = event_id if isinstance(event_id, str) else None
    if not event_id_str or not EVENT_ID_RE.match(event_id_str):
        return (
            None,
            IngestEventError(
                index=index, event_id=event_id_str, field="event_id", reason="invalid_event_id"
            ),
            False,
        )

    allowed_top_keys = {
        "event_id",
        "sequence_no",
        "event_type",
        "occurred_at",
        "payload_version",
        "route",
        "data",
    }
    extra_keys = set(raw_event) - allowed_top_keys
    if extra_keys:
        return (
            None,
            IngestEventError(
                index=index,
                event_id=event_id_str,
                field=sorted(extra_keys)[0],
                reason="unexpected_field",
            ),
            False,
        )

    seq = raw_event.get("sequence_no")
    if not isinstance(seq, int) or isinstance(seq, bool) or seq < 1 or seq > 2_147_483_647:
        return (
            None,
            IngestEventError(
                index=index, event_id=event_id_str, field="sequence_no", reason="invalid_sequence"
            ),
            False,
        )

    payload_version = raw_event.get("payload_version")
    if payload_version != 1:
        return (
            None,
            IngestEventError(
                index=index,
                event_id=event_id_str,
                field="payload_version",
                reason="unsupported_payload_version",
            ),
            False,
        )

    event_type = raw_event.get("event_type")
    if not isinstance(event_type, str) or event_type not in EVENT_DATA_MODELS:
        return (
            None,
            IngestEventError(
                index=index,
                event_id=event_id_str,
                field="event_type",
                reason="unsupported_event_type",
            ),
            False,
        )

    try:
        parsed_ts = parse_utc_timestamp(raw_event.get("occurred_at"))
    except ValueError:
        return (
            None,
            IngestEventError(
                index=index, event_id=event_id_str, field="occurred_at", reason="invalid_timestamp"
            ),
            False,
        )

    timestamp_estimated = False
    clock_skewed = False
    if parsed_ts is None:
        occurred_at = server_now
        timestamp_estimated = True
    elif parsed_ts - server_now > _FUTURE_SKEW_THRESHOLD:
        occurred_at = parsed_ts
        timestamp_estimated = True
        clock_skewed = True
    else:
        occurred_at = parsed_ts

    raw_data = raw_event.get("data")
    if not isinstance(raw_data, dict):
        return (
            None,
            IngestEventError(index=index, event_id=event_id_str, field="data", reason="invalid"),
            False,
        )

    try:
        encoded_size = len(json.dumps(raw_data, separators=(",", ":")).encode("utf-8"))
    except (TypeError, ValueError):
        return (
            None,
            IngestEventError(index=index, event_id=event_id_str, field="data", reason="invalid"),
            False,
        )
    if encoded_size > max_data_bytes:
        return (
            None,
            IngestEventError(
                index=index, event_id=event_id_str, field="data", reason="event_data_too_large"
            ),
            False,
        )

    model_cls = EVENT_DATA_MODELS[event_type]
    try:
        validated_data = model_cls.model_validate(raw_data).model_dump(exclude_none=True)
    except ValidationError as exc:
        err_list = exc.errors()
        if err_list:
            first_err = err_list[0]
            field_name = ".".join(str(p) for p in first_err.get("loc", ("data",)))
            reason = str(first_err.get("type", "invalid_data"))
        else:
            field_name = "data"
            reason = "invalid_data"
        return (
            None,
            IngestEventError(
                index=index, event_id=event_id_str, field=f"data.{field_name}", reason=reason
            ),
            False,
        )

    sanitized_data, _ = _sanitize_event_data(event_type, validated_data)

    raw_route = raw_event.get("route")
    clean_route: str | None = None
    if isinstance(raw_route, str) and raw_route.strip():
        clean_route, _ = redact_url(raw_route)
    elif isinstance(sanitized_data.get("route"), str):
        clean_route = str(sanitized_data["route"])
    elif isinstance(sanitized_data.get("to_route"), str):
        clean_route = str(sanitized_data["to_route"])

    prepared = PreparedEvent(
        client_event_id=event_id_str,
        sequence_no=seq,
        event_type=event_type,
        payload_version=1,
        occurred_at=occurred_at,
        server_received_at=server_now,
        timestamp_estimated=timestamp_estimated,
        route=clean_route,
        data_json=sanitized_data,
    )
    return prepared, None, clock_skewed


def _merge_warnings(existing: list[str], additions: list[str]) -> list[str]:
    merged = list(existing)
    for item in additions:
        if item not in merged:
            merged.append(item)
    return merged


def ingest_batch(
    db: Session,
    *,
    sdk_key: SdkKey,
    project: Project,
    envelope: IngestBatchEnvelope,
    settings: Settings,
) -> tuple[IngestBatchResponse, int]:
    """Process one validated envelope with partial-batch isolation and idempotency (ADR-0005)."""
    if len(envelope.events) == 0:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="INVALID_EVENT_BATCH",
            message="Batch must contain at least one event.",
        )
    if len(envelope.events) > settings.ingest_max_events_per_batch:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="INVALID_EVENT_BATCH",
            message=f"Batch exceeds maximum of {settings.ingest_max_events_per_batch} events.",
        )

    server_now = datetime.now(UTC)
    prepared: list[PreparedEvent] = []
    errors: list[IngestEventError] = []
    warnings: list[str] = []
    saw_clock_skew = False

    for idx, raw_event in enumerate(envelope.events):
        ev, err, skewed = _validate_single_event(
            idx,
            raw_event,
            server_now=server_now,
            max_data_bytes=settings.ingest_max_event_data_bytes,
        )
        if err is not None:
            errors.append(err)
        elif ev is not None:
            prepared.append(ev)
            saw_clock_skew = saw_clock_skew or skewed

    if not prepared:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="INVALID_EVENT_BATCH",
            message="All events in batch failed validation.",
            details=[e.model_dump() for e in errors],
        )

    if envelope.environment and envelope.environment != project.environment:
        warnings.append("environment_mismatch")
    if saw_clock_skew:
        warnings.append("clock_skew_detected")
    if envelope.dropped_events_count > 0:
        warnings.append("sdk_dropped_events")

    started_at = min(e.occurred_at for e in prepared)
    last_event_at = max(e.occurred_at for e in prepared)
    route_summary = next((e.route for e in reversed(prepared) if e.route), None)
    ctx = envelope.client_context

    try:
        session = telemetry_repo.upsert_session(
            db,
            project_id=project.id,
            client_session_id=envelope.session_id,
            sdk_version=envelope.sdk_version,
            reported_environment=envelope.environment,
            browser_family=ctx.browser_family if ctx else None,
            os_family=ctx.os_family if ctx else None,
            viewport=ctx.viewport if ctx else None,
            user_agent_summary=ctx.user_agent_summary if ctx else None,
            started_at=started_at,
            last_event_at=last_event_at,
            route_summary=route_summary,
        )
        batch = telemetry_repo.create_batch(
            db,
            project_id=project.id,
            session_id=session.id,
            client_batch_id=envelope.batch_id,
            sdk_version=envelope.sdk_version,
        )
        accepted, duplicates, conflicts, accepted_errors = (
            telemetry_repo.insert_events_idempotently(
                db,
                project_id=project.id,
                session_id=session.id,
                batch_id=batch.id,
                events=prepared,
            )
        )
        for idx, cid, reason in conflicts:
            errors.append(
                IngestEventError(index=idx, event_id=cid, field="sequence_no", reason=reason)
            )

        rejected = len(errors)
        batch.accepted_count = accepted
        batch.duplicate_count = duplicates
        batch.rejected_count = rejected
        batch.received_at = server_now

        session.event_count += accepted
        session.error_count += accepted_errors
        session.rejected_events_count += rejected
        if envelope.dropped_events_count > session.dropped_events_count:
            session.dropped_events_count = envelope.dropped_events_count

        if rejected > 0:
            warnings.append("rejected_events")
        missing_count, _ = telemetry_repo.compute_sequence_gaps(db, session.id)
        if missing_count > 0:
            warnings.append("sequence_gap_detected")

        session.capture_warnings = _merge_warnings(session.capture_warnings, warnings)
        if (
            session.dropped_events_count > 0
            or session.rejected_events_count > 0
            or missing_count > 0
            or "environment_mismatch" in session.capture_warnings
        ):
            session.completeness_status = "partial"

        sdk_key.last_used_at = server_now
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        logger.error("Ingestion DB write failed", extra={"error_type": type(exc).__name__})
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="INGESTION_UNAVAILABLE",
            message="Event storage is temporarily unavailable. Please retry.",
        ) from exc

    response = IngestBatchResponse(
        batch_id=f"bat_{batch.id.hex}",
        accepted=accepted,
        duplicates=duplicates,
        rejected=rejected,
        warnings=sorted(set(warnings)),
        errors=errors,
        server_received_at=server_now,
    )
    return response, status.HTTP_200_OK
