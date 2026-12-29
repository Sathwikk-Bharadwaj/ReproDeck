"""Bug Capsule business logic: window validation, lifecycle, completeness, and V1 share links."""

import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.core.pagination import (
    decode_cursor,
    encode_cursor,
    parse_datetime_cursor,
    parse_uuid_cursor,
)
from app.core.security import hash_secret_token
from app.models.capsule import Capsule, CapsuleNote, CapsuleShareLink
from app.models.project import Project
from app.models.telemetry import BrowserSession, Event
from app.models.user import User
from app.models.workspace import WorkspaceMember
from app.repositories import audit_repo, capsule_repo, telemetry_repo
from app.schemas.capsule import (
    CapsuleCreateRequest,
    CapsuleDetailOut,
    CapsuleEventsResponse,
    CapsuleNoteCreateRequest,
    CapsuleNoteOut,
    CapsuleOut,
    CapsuleUpdateRequest,
    PaginatedCapsulesResponse,
    ShareLinkCreatedResponse,
    ShareLinkOut,
)
from app.schemas.ingest import EventOut, SequenceGapSummary

MAX_CAPSULE_WINDOW_SPAN = timedelta(hours=24)
MAX_CAPSULE_EVENTS = 2000

ALLOWED_STATUS_TRANSITIONS: dict[str, frozenset[str]] = {
    "draft": frozenset({"draft", "open", "wont_fix"}),
    "open": frozenset({"open", "investigating", "wont_fix"}),
    "investigating": frozenset({"investigating", "open", "resolved", "wont_fix"}),
    "resolved": frozenset({"resolved", "open", "investigating"}),
    "wont_fix": frozenset({"wont_fix", "open"}),
}


def _to_capsule_out(capsule: Capsule, project: Project) -> CapsuleOut:
    return CapsuleOut(
        id=capsule.id,
        project_id=capsule.project_id,
        project_name=project.name,
        environment=project.environment,
        session_id=capsule.session_id,
        original_session_ref=capsule.original_session_ref,
        session_deleted_at=capsule.session_deleted_at,
        events_purged_at=capsule.events_purged_at,
        title=capsule.title,
        summary=capsule.summary,
        severity=capsule.severity,
        status=capsule.status,
        tags=list(capsule.tags),
        ticket_ref=capsule.ticket_ref,
        time_start=capsule.time_start,
        time_end=capsule.time_end,
        seq_start=capsule.seq_start,
        seq_end=capsule.seq_end,
        completeness_status=capsule.completeness_status,
        completeness_reasons=list(capsule.completeness_reasons),
        session_snapshot_json=dict(capsule.session_snapshot_json),
        created_by=capsule.created_by,
        resolved_at=capsule.resolved_at,
        created_at=capsule.created_at,
        updated_at=capsule.updated_at,
    )


def _to_capsule_detail(db: Session, capsule: Capsule, project: Project) -> CapsuleDetailOut:
    note_rows = capsule_repo.list_notes_for_capsule(db, capsule.id)
    notes = [
        CapsuleNoteOut(
            id=n.id,
            capsule_id=n.capsule_id,
            author_id=n.author_id,
            author_name=author_name,
            note_type=n.note_type,
            body=n.body,
            created_at=n.created_at,
        )
        for n, author_name in note_rows
    ]
    base = _to_capsule_out(capsule, project).model_dump()
    next_allowed = sorted(ALLOWED_STATUS_TRANSITIONS.get(capsule.status, frozenset()))
    return CapsuleDetailOut(
        **base,
        session_unavailable=(capsule.session_id is None or capsule.session_deleted_at is not None),
        notes=notes,
        allowed_next_statuses=next_allowed,
    )


def _require_capsule(db: Session, capsule_id: uuid.UUID, user: User) -> tuple[Capsule, Project]:
    row = capsule_repo.get_capsule_with_project_for_user(db, capsule_id=capsule_id, user_id=user.id)
    if row is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="CAPSULE_NOT_FOUND",
            message="Bug Capsule not found.",
        )
    return row


def create_capsule(db: Session, *, payload: CapsuleCreateRequest, user: User) -> CapsuleDetailOut:
    row = db.execute(
        select(BrowserSession, Project)
        .join(Project, Project.id == BrowserSession.project_id)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Project.workspace_id)
        .where(BrowserSession.id == payload.session_id, WorkspaceMember.user_id == user.id)
    ).first()
    if row is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SESSION_NOT_FOUND",
            message="Session not found.",
        )
    session, project = row[0], row[1]

    time_start = payload.time_start or session.started_at
    time_end = payload.time_end or session.last_event_at
    if time_start.tzinfo is None or time_end.tzinfo is None:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="INVALID_CAPSULE_WINDOW",
            message="Capsule window timestamps must include timezone (UTC Z).",
        )
    if time_end < time_start:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="INVALID_CAPSULE_WINDOW",
            message="time_end must be greater than or equal to time_start.",
        )
    if (time_end - time_start) > MAX_CAPSULE_WINDOW_SPAN:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="INVALID_CAPSULE_WINDOW",
            message="Capsule window cannot exceed 24 hours.",
        )

    window_stats = db.execute(
        select(
            func.count(Event.id), func.min(Event.sequence_no), func.max(Event.sequence_no)
        ).where(
            Event.session_id == session.id,
            Event.occurred_at >= time_start,
            Event.occurred_at <= time_end,
        )
    ).one()
    win_count = int(window_stats[0] or 0)
    seq_start = window_stats[1]
    seq_end = window_stats[2]

    if win_count > MAX_CAPSULE_EVENTS:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="INVALID_CAPSULE_WINDOW",
            message=f"Selected window contains {win_count} events (max {MAX_CAPSULE_EVENTS}).",
        )

    reasons: list[str] = list(session.capture_warnings)
    missing_count, _ = telemetry_repo.compute_sequence_gaps(db, session.id)
    if missing_count > 0:
        msg = f"{missing_count} sequence gap(s) detected in session"
        if msg not in reasons:
            reasons.append(msg)
    if session.dropped_events_count > 0:
        reasons.append(f"{session.dropped_events_count} event(s) dropped by SDK queue")
    if session.rejected_events_count > 0:
        reasons.append(f"{session.rejected_events_count} event(s) rejected by validation")
    if win_count == 0:
        reasons.append("No events captured inside the selected time window")

    completeness_status = (
        "partial" if reasons or session.completeness_status != "complete" else "complete"
    )

    snapshot = {
        "client_session_id": session.client_session_id,
        "sdk_version": session.sdk_version,
        "reported_environment": session.reported_environment,
        "browser_family": session.browser_family,
        "os_family": session.os_family,
        "viewport": session.viewport,
        "route_summary": session.route_summary,
        "session_event_count": session.event_count,
        "session_error_count": session.error_count,
        "window_event_count": win_count,
    }

    capsule = Capsule(
        id=uuid.uuid4(),
        project_id=project.id,
        session_id=session.id,
        original_session_ref=session.client_session_id,
        title=payload.title,
        summary=payload.summary,
        severity=payload.severity,
        status=payload.status,
        tags=payload.tags,
        ticket_ref=payload.ticket_ref,
        time_start=time_start,
        time_end=time_end,
        seq_start=seq_start,
        seq_end=seq_end,
        completeness_status=completeness_status,
        completeness_reasons=reasons,
        session_snapshot_json=snapshot,
        created_by=user.id,
    )
    db.add(capsule)
    db.flush()
    audit_repo.record_event(
        db,
        workspace_id=project.workspace_id,
        project_id=project.id,
        actor_user_id=user.id,
        action="capsule.created",
        resource_type="capsule",
        resource_id=str(capsule.id),
        metadata={"severity": capsule.severity, "status": capsule.status},
    )
    db.commit()
    db.refresh(capsule)
    return _to_capsule_detail(db, capsule, project)


def list_capsules(
    db: Session,
    *,
    user: User,
    limit: int,
    cursor: str | None,
    project_id: uuid.UUID | None,
    environment: str | None,
    severity: str | None,
    capsule_status: str | None,
    query_text: str | None,
    time_from: datetime | None,
    time_to: datetime | None,
) -> PaginatedCapsulesResponse:
    cursor_ts: datetime | None = None
    cursor_id: uuid.UUID | None = None
    if cursor:
        data = decode_cursor(cursor)
        cursor_ts = parse_datetime_cursor(data, "ts")
        cursor_id = parse_uuid_cursor(data, "id")

    rows = capsule_repo.list_capsules_for_user(
        db,
        user_id=user.id,
        limit=limit,
        cursor_ts=cursor_ts,
        cursor_id=cursor_id,
        project_id=project_id,
        environment=environment,
        severity=severity,
        status=capsule_status,
        query_text=query_text,
        time_from=time_from,
        time_to=time_to,
    )
    has_more = len(rows) > limit
    page = rows[:limit]
    next_cursor: str | None = None
    if has_more and page:
        last_cap = page[-1][0]
        next_cursor = encode_cursor({"ts": last_cap.created_at.isoformat(), "id": str(last_cap.id)})

    return PaginatedCapsulesResponse(
        items=[_to_capsule_out(c, p) for c, p in page],
        next_cursor=next_cursor,
        has_more=has_more,
    )


def get_capsule_detail(db: Session, *, capsule_id: uuid.UUID, user: User) -> CapsuleDetailOut:
    capsule, project = _require_capsule(db, capsule_id, user)
    return _to_capsule_detail(db, capsule, project)


def get_capsule_events(
    db: Session,
    *,
    capsule_id: uuid.UUID,
    user: User,
    limit: int,
    cursor: str | None,
    order: Literal["sequence", "occurred_at"],
    event_type: str | None,
) -> CapsuleEventsResponse:
    capsule, _ = _require_capsule(db, capsule_id, user)
    if capsule.session_id is None or capsule.session_deleted_at is not None:
        return CapsuleEventsResponse(
            items=[],
            next_cursor=None,
            has_more=False,
            sequence_gaps=SequenceGapSummary(missing_count=0, missing_sample=[]),
            session_unavailable=True,
        )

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
        session_id=capsule.session_id,
        limit=limit,
        event_type=event_type,
        order=order,
        time_from=capsule.time_start,
        time_to=capsule.time_end,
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

    missing_count, missing_sample = telemetry_repo.compute_sequence_gaps(db, capsule.session_id)
    return CapsuleEventsResponse(
        items=[EventOut.model_validate(e) for e in page],
        next_cursor=next_cursor,
        has_more=has_more,
        sequence_gaps=SequenceGapSummary(
            missing_count=missing_count, missing_sample=missing_sample
        ),
        session_unavailable=False,
    )


def update_capsule(
    db: Session,
    *,
    capsule_id: uuid.UUID,
    payload: CapsuleUpdateRequest,
    user: User,
) -> CapsuleDetailOut:
    capsule, project = _require_capsule(db, capsule_id, user)
    changed: list[str] = []

    if payload.status is not None:
        allowed = ALLOWED_STATUS_TRANSITIONS.get(capsule.status, frozenset())
        if payload.status not in allowed:
            raise AppError(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                code="INVALID_STATUS_TRANSITION",
                message=f"Cannot transition capsule from '{capsule.status}' to '{payload.status}'.",
            )
        if payload.status != capsule.status:
            capsule.status = payload.status
            capsule.resolved_at = datetime.now(UTC) if payload.status == "resolved" else None
            changed.append("status")

    if payload.title is not None:
        capsule.title = payload.title
        changed.append("title")
    if payload.summary is not None:
        capsule.summary = payload.summary
        changed.append("summary")
    if payload.severity is not None:
        capsule.severity = payload.severity
        changed.append("severity")
    if payload.tags is not None:
        capsule.tags = payload.tags
        changed.append("tags")
    if payload.ticket_ref is not None:
        capsule.ticket_ref = payload.ticket_ref
        changed.append("ticket_ref")

    if changed:
        capsule.updated_at = datetime.now(UTC)
        audit_repo.record_event(
            db,
            workspace_id=project.workspace_id,
            project_id=project.id,
            actor_user_id=user.id,
            action="capsule.updated",
            resource_type="capsule",
            resource_id=str(capsule.id),
            metadata={"changed_fields": changed, "status": capsule.status},
        )
        db.commit()
        db.refresh(capsule)

    return _to_capsule_detail(db, capsule, project)


def delete_capsule(db: Session, *, capsule_id: uuid.UUID, user: User) -> None:
    capsule, project = _require_capsule(db, capsule_id, user)
    title = capsule.title
    db.delete(capsule)
    audit_repo.record_event(
        db,
        workspace_id=project.workspace_id,
        project_id=project.id,
        actor_user_id=user.id,
        action="capsule.deleted",
        resource_type="capsule",
        resource_id=str(capsule_id),
        metadata={"title": title[:80]},
    )
    db.commit()


def add_note(
    db: Session,
    *,
    capsule_id: uuid.UUID,
    payload: CapsuleNoteCreateRequest,
    user: User,
) -> CapsuleNoteOut:
    capsule, _ = _require_capsule(db, capsule_id, user)
    note = CapsuleNote(
        id=uuid.uuid4(),
        capsule_id=capsule.id,
        author_id=user.id,
        note_type=payload.note_type,
        body=payload.body,
    )
    db.add(note)
    capsule.updated_at = datetime.now(UTC)
    db.commit()
    db.refresh(note)
    return CapsuleNoteOut(
        id=note.id,
        capsule_id=note.capsule_id,
        author_id=note.author_id,
        author_name=user.display_name,
        note_type=note.note_type,
        body=note.body,
        created_at=note.created_at,
    )


def create_share_link(
    db: Session,
    *,
    capsule_id: uuid.UUID,
    expires_in_hours: int,
    user: User,
    settings: Settings,
) -> ShareLinkCreatedResponse:
    capsule, project = _require_capsule(db, capsule_id, user)
    raw_token = f"csh_{secrets.token_urlsafe(24)}"
    token_hash = hash_secret_token(raw_token, settings.key_hash_pepper)
    expires_at = datetime.now(UTC) + timedelta(hours=expires_in_hours)

    link = CapsuleShareLink(
        id=uuid.uuid4(),
        capsule_id=capsule.id,
        token_hash=token_hash,
        created_by=user.id,
        expires_at=expires_at,
    )
    db.add(link)
    db.flush()
    audit_repo.record_event(
        db,
        workspace_id=project.workspace_id,
        project_id=project.id,
        actor_user_id=user.id,
        action="capsule.share_link_created",
        resource_type="capsule_share_link",
        resource_id=str(link.id),
        metadata={"capsule_id": str(capsule.id)},
    )
    db.commit()
    db.refresh(link)
    return ShareLinkCreatedResponse(
        link=ShareLinkOut.model_validate(link),
        token=raw_token,
        share_path=f"/shared/{raw_token}",
    )


def list_share_links(db: Session, *, capsule_id: uuid.UUID, user: User) -> list[ShareLinkOut]:
    capsule, _ = _require_capsule(db, capsule_id, user)
    return [
        ShareLinkOut.model_validate(link) for link in capsule_repo.list_share_links(db, capsule.id)
    ]


def revoke_share_link(
    db: Session,
    *,
    capsule_id: uuid.UUID,
    link_id: uuid.UUID,
    user: User,
) -> None:
    capsule, project = _require_capsule(db, capsule_id, user)
    link = capsule_repo.get_share_link_by_id(db, capsule_id=capsule.id, link_id=link_id)
    if link is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SHARE_LINK_NOT_FOUND",
            message="Share link not found.",
        )
    if link.revoked_at is None:
        link.revoked_at = datetime.now(UTC)
        audit_repo.record_event(
            db,
            workspace_id=project.workspace_id,
            project_id=project.id,
            actor_user_id=user.id,
            action="capsule.share_link_revoked",
            resource_type="capsule_share_link",
            resource_id=str(link.id),
            metadata={"capsule_id": str(capsule.id)},
        )
        db.commit()


def open_shared_capsule(
    db: Session,
    *,
    raw_token: str,
    user: User,
    settings: Settings,
) -> CapsuleDetailOut:
    token_hash = hash_secret_token(raw_token, settings.key_hash_pepper)
    row = capsule_repo.get_active_share_capsule_for_user(
        db,
        token_hash=token_hash,
        user_id=user.id,
        now=datetime.now(UTC),
    )
    if row is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SHARE_LINK_NOT_FOUND",
            message="Share link is invalid, expired, revoked, or not accessible.",
        )
    return _to_capsule_detail(db, row[0], row[1])
