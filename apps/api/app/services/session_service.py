"""Session and event query service enforcing strict workspace ownership."""

import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.pagination import (
    decode_cursor,
    encode_cursor,
    parse_datetime_cursor,
    parse_uuid_cursor,
)
from app.models.project import Project
from app.models.telemetry import BrowserSession
from app.models.user import User
from app.models.workspace import WorkspaceMember
from app.repositories import audit_repo, capsule_repo, telemetry_repo
from app.schemas.ingest import (
    EventOut,
    PaginatedEventsResponse,
    PaginatedSessionsResponse,
    SequenceGapSummary,
    SessionDetailOut,
    SessionOut,
)
from app.services import project_service


def _get_session_and_project_or_404(
    db: Session,
    *,
    session_id: uuid.UUID,
    user: User,
) -> tuple[BrowserSession, Project]:
    stmt = (
        select(BrowserSession, Project)
        .join(Project, Project.id == BrowserSession.project_id)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Project.workspace_id)
        .where(BrowserSession.id == session_id, WorkspaceMember.user_id == user.id)
    )
    row = db.execute(stmt).first()
    if row is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SESSION_NOT_FOUND",
            message="Session not found.",
        )
    return row[0], row[1]


def list_project_sessions(
    db: Session,
    *,
    project_id: uuid.UUID,
    user: User,
    limit: int,
    cursor: str | None,
) -> PaginatedSessionsResponse:
    project_service.get_project_or_404(db, project_id=project_id, user=user)

    cursor_ts: datetime | None = None
    cursor_id: uuid.UUID | None = None
    if cursor:
        data = decode_cursor(cursor)
        cursor_ts = parse_datetime_cursor(data, "ts")
        cursor_id = parse_uuid_cursor(data, "id")

    rows = telemetry_repo.list_sessions_for_project(
        db,
        project_id=project_id,
        limit=limit,
        cursor_ts=cursor_ts,
        cursor_id=cursor_id,
    )
    has_more = len(rows) > limit
    page = rows[:limit]
    next_cursor: str | None = None
    if has_more and page:
        last = page[-1]
        next_cursor = encode_cursor({"ts": last.last_event_at.isoformat(), "id": str(last.id)})

    return PaginatedSessionsResponse(
        items=[SessionOut.model_validate(s) for s in page],
        next_cursor=next_cursor,
        has_more=has_more,
    )


def get_session_detail(
    db: Session,
    *,
    session_id: uuid.UUID,
    user: User,
) -> SessionDetailOut:
    session, _ = _get_session_and_project_or_404(db, session_id=session_id, user=user)
    missing_count, missing_sample = telemetry_repo.compute_sequence_gaps(db, session.id)
    base = SessionOut.model_validate(session).model_dump()
    return SessionDetailOut(
        **base,
        sequence_gaps=SequenceGapSummary(
            missing_count=missing_count, missing_sample=missing_sample
        ),
    )


def list_session_events(
    db: Session,
    *,
    session_id: uuid.UUID,
    user: User,
    limit: int,
    cursor: str | None,
    event_type: str | None,
    order: Literal["sequence", "occurred_at"],
    time_from: datetime | None,
    time_to: datetime | None,
) -> PaginatedEventsResponse:
    session, _ = _get_session_and_project_or_404(db, session_id=session_id, user=user)

    cursor_seq: int | None = None
    cursor_ts: datetime | None = None
    if cursor:
        data = decode_cursor(cursor)
        seq_raw = data.get("seq")
        if not isinstance(seq_raw, int) or isinstance(seq_raw, bool):
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="INVALID_CURSOR",
                message="Pagination cursor is invalid.",
            )
        cursor_seq = seq_raw
        if order == "occurred_at":
            cursor_ts = parse_datetime_cursor(data, "ts")

    rows = telemetry_repo.list_events_for_session(
        db,
        session_id=session.id,
        limit=limit,
        event_type=event_type,
        order=order,
        time_from=time_from,
        time_to=time_to,
        cursor_seq=cursor_seq,
        cursor_ts=cursor_ts,
    )
    has_more = len(rows) > limit
    page = rows[:limit]
    next_cursor: str | None = None
    if has_more and page:
        last = page[-1]
        payload: dict[str, object] = {"seq": last.sequence_no}
        if order == "occurred_at":
            payload["ts"] = last.occurred_at.isoformat()
        next_cursor = encode_cursor(payload)

    missing_count, missing_sample = telemetry_repo.compute_sequence_gaps(db, session.id)
    return PaginatedEventsResponse(
        items=[EventOut.model_validate(e) for e in page],
        next_cursor=next_cursor,
        has_more=has_more,
        sequence_gaps=SequenceGapSummary(
            missing_count=missing_count, missing_sample=missing_sample
        ),
    )


def delete_session(
    db: Session,
    *,
    session_id: uuid.UUID,
    user: User,
) -> None:
    session, project = _get_session_and_project_or_404(db, session_id=session_id, user=user)
    client_ref = session.client_session_id
    affected_capsules = capsule_repo.mark_capsules_session_deleted(
        db, session_id=session.id, now=datetime.now(UTC)
    )
    telemetry_repo.delete_session(db, session)
    audit_repo.record_event(
        db,
        workspace_id=project.workspace_id,
        project_id=project.id,
        actor_user_id=user.id,
        action="session.deleted",
        resource_type="session",
        resource_id=str(session_id),
        metadata={"client_session_id": client_ref, "affected_capsules": affected_capsules},
    )
    db.commit()
