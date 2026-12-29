"""PostgreSQL repository for sessions, ingestion batches, and ordered idempotent events."""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import and_, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models.telemetry import ERROR_EVENT_TYPES, BrowserSession, Event, IngestionBatch


@dataclass(frozen=True)
class PreparedEvent:
    """Validated, defense-in-depth sanitized event ready for idempotent insertion."""

    client_event_id: str
    sequence_no: int
    event_type: str
    payload_version: int
    occurred_at: datetime
    server_received_at: datetime
    timestamp_estimated: bool
    route: str | None
    data_json: dict[str, Any]


def upsert_session(
    db: Session,
    *,
    project_id: uuid.UUID,
    client_session_id: str,
    sdk_version: str,
    reported_environment: str | None,
    browser_family: str | None,
    os_family: str | None,
    viewport: str | None,
    user_agent_summary: str | None,
    started_at: datetime,
    last_event_at: datetime,
    route_summary: str | None,
) -> BrowserSession:
    """Atomically create or fetch a project-scoped session to avoid concurrent insert races."""
    insert_stmt = (
        pg_insert(BrowserSession)
        .values(
            id=uuid.uuid4(),
            project_id=project_id,
            client_session_id=client_session_id,
            sdk_version=sdk_version,
            reported_environment=reported_environment,
            browser_family=browser_family,
            os_family=os_family,
            viewport=viewport,
            user_agent_summary=user_agent_summary,
            route_summary=route_summary,
            started_at=started_at,
            last_event_at=last_event_at,
            completeness_status="complete",
            capture_warnings=[],
        )
        .on_conflict_do_nothing(constraint="uq_sessions_project_client_session")
    )
    db.execute(insert_stmt)
    session = db.execute(
        select(BrowserSession).where(
            BrowserSession.project_id == project_id,
            BrowserSession.client_session_id == client_session_id,
        )
    ).scalar_one()

    # Enrich metadata if newly provided on a later batch.
    session.sdk_version = sdk_version
    if reported_environment is not None:
        session.reported_environment = reported_environment
    if browser_family is not None and session.browser_family is None:
        session.browser_family = browser_family
    if os_family is not None and session.os_family is None:
        session.os_family = os_family
    if viewport is not None and session.viewport is None:
        session.viewport = viewport
    if user_agent_summary is not None and session.user_agent_summary is None:
        session.user_agent_summary = user_agent_summary
    if route_summary is not None:
        session.route_summary = route_summary
    if started_at < session.started_at:
        session.started_at = started_at
    if last_event_at > session.last_event_at:
        session.last_event_at = last_event_at
    db.flush()
    return session


def create_batch(
    db: Session,
    *,
    project_id: uuid.UUID,
    session_id: uuid.UUID,
    client_batch_id: str | None,
    sdk_version: str,
) -> IngestionBatch:
    batch = IngestionBatch(
        id=uuid.uuid4(),
        project_id=project_id,
        session_id=session_id,
        client_batch_id=client_batch_id,
        sdk_version=sdk_version,
    )
    db.add(batch)
    db.flush()
    return batch


def insert_events_idempotently(
    db: Session,
    *,
    project_id: uuid.UUID,
    session_id: uuid.UUID,
    batch_id: uuid.UUID,
    events: list[PreparedEvent],
) -> tuple[int, int, list[tuple[int, str, str]], int]:
    """Insert events handling both duplicate event_id and sequence_no conflicts safely.

    Returns (accepted_count, duplicate_count, sequence_conflicts, accepted_error_count).
    sequence_conflicts entries are (index_in_input, client_event_id, reason).
    """
    accepted = 0
    duplicates = 0
    accepted_errors = 0
    conflicts: list[tuple[int, str, str]] = []

    if not events:
        return accepted, duplicates, conflicts, accepted_errors

    seen_event_ids = set(
        db.execute(
            select(Event.client_event_id).where(
                Event.project_id == project_id,
                Event.client_event_id.in_([e.client_event_id for e in events]),
            )
        )
        .scalars()
        .all()
    )
    seen_sequences = set(
        db.execute(
            select(Event.sequence_no).where(
                Event.session_id == session_id,
                Event.sequence_no.in_([e.sequence_no for e in events]),
            )
        )
        .scalars()
        .all()
    )

    candidates: list[tuple[int, PreparedEvent]] = []
    for idx, ev in enumerate(events):
        if ev.client_event_id in seen_event_ids:
            duplicates += 1
            continue
        if ev.sequence_no in seen_sequences:
            conflicts.append((idx, ev.client_event_id, "duplicate_sequence_no"))
            continue
        seen_event_ids.add(ev.client_event_id)
        seen_sequences.add(ev.sequence_no)
        candidates.append((idx, ev))

    if not candidates:
        return accepted, duplicates, conflicts, accepted_errors

    # Single batched multi-row INSERT ... ON CONFLICT DO NOTHING (3 DB round-trips per batch).
    rows = [
        {
            "id": uuid.uuid4(),
            "project_id": project_id,
            "session_id": session_id,
            "batch_id": batch_id,
            "client_event_id": ev.client_event_id,
            "sequence_no": ev.sequence_no,
            "event_type": ev.event_type,
            "payload_version": ev.payload_version,
            "occurred_at": ev.occurred_at,
            "server_received_at": ev.server_received_at,
            "timestamp_estimated": ev.timestamp_estimated,
            "route": ev.route,
            "data_json": ev.data_json,
        }
        for _, ev in candidates
    ]
    returned = db.execute(
        pg_insert(Event)
        .values(rows)
        .on_conflict_do_nothing()
        .returning(Event.client_event_id, Event.event_type)
    ).all()

    inserted_ids: set[str] = set()
    for client_event_id, event_type in returned:
        inserted_ids.add(client_event_id)
        accepted += 1
        if event_type in ERROR_EVENT_TYPES:
            accepted_errors += 1

    # Re-query only non-returned candidates (rare concurrent insert race).
    missed = [(idx, ev) for idx, ev in candidates if ev.client_event_id not in inserted_ids]
    if missed:
        raced_existing_ids = set(
            db.execute(
                select(Event.client_event_id).where(
                    Event.project_id == project_id,
                    Event.client_event_id.in_([ev.client_event_id for _, ev in missed]),
                )
            )
            .scalars()
            .all()
        )
        for idx, ev in missed:
            if ev.client_event_id in raced_existing_ids:
                duplicates += 1
            else:
                conflicts.append((idx, ev.client_event_id, "duplicate_sequence_no"))

    return accepted, duplicates, conflicts, accepted_errors


def compute_sequence_gaps(db: Session, session_id: uuid.UUID) -> tuple[int, list[int]]:
    """Detect missing integers in 1..max(sequence_no) without unbounded memory use."""
    max_seq = db.execute(
        select(func.max(Event.sequence_no)).where(Event.session_id == session_id)
    ).scalar_one_or_none()
    if max_seq is None or max_seq <= 0:
        return 0, []

    present = db.execute(
        select(Event.sequence_no)
        .where(Event.session_id == session_id)
        .order_by(Event.sequence_no.asc())
    ).scalars()

    missing_count = 0
    sample: list[int] = []
    expected = 1
    for seq in present:
        if seq > expected:
            gap_size = seq - expected
            missing_count += gap_size
            if len(sample) < 20:
                end = min(seq, expected + (20 - len(sample)))
                sample.extend(range(expected, end))
        expected = seq + 1
    return missing_count, sample


def list_sessions_for_project(
    db: Session,
    *,
    project_id: uuid.UUID,
    limit: int,
    cursor_ts: datetime | None,
    cursor_id: uuid.UUID | None,
) -> list[BrowserSession]:
    stmt = select(BrowserSession).where(BrowserSession.project_id == project_id)
    if cursor_ts is not None and cursor_id is not None:
        stmt = stmt.where(
            or_(
                BrowserSession.last_event_at < cursor_ts,
                and_(BrowserSession.last_event_at == cursor_ts, BrowserSession.id < cursor_id),
            )
        )
    stmt = stmt.order_by(BrowserSession.last_event_at.desc(), BrowserSession.id.desc()).limit(
        limit + 1
    )
    return list(db.execute(stmt).scalars().all())


def get_session_for_project_ids(
    db: Session,
    *,
    session_id: uuid.UUID,
    project_id: uuid.UUID,
) -> BrowserSession | None:
    return db.execute(
        select(BrowserSession).where(
            BrowserSession.id == session_id,
            BrowserSession.project_id == project_id,
        )
    ).scalar_one_or_none()


def list_events_for_session(
    db: Session,
    *,
    session_id: uuid.UUID,
    limit: int,
    event_type: str | None,
    order: str,
    time_from: datetime | None,
    time_to: datetime | None,
    cursor_seq: int | None,
    cursor_ts: datetime | None,
) -> list[Event]:
    stmt = select(Event).where(Event.session_id == session_id)
    if event_type:
        stmt = stmt.where(Event.event_type == event_type)
    if time_from is not None:
        stmt = stmt.where(Event.occurred_at >= time_from)
    if time_to is not None:
        stmt = stmt.where(Event.occurred_at <= time_to)

    if order == "occurred_at":
        if cursor_ts is not None and cursor_seq is not None:
            stmt = stmt.where(
                or_(
                    Event.occurred_at > cursor_ts,
                    and_(Event.occurred_at == cursor_ts, Event.sequence_no > cursor_seq),
                )
            )
        stmt = stmt.order_by(Event.occurred_at.asc(), Event.sequence_no.asc())
    else:
        if cursor_seq is not None:
            stmt = stmt.where(Event.sequence_no > cursor_seq)
        stmt = stmt.order_by(Event.sequence_no.asc())

    stmt = stmt.limit(limit + 1)
    return list(db.execute(stmt).scalars().all())


def delete_session(db: Session, session: BrowserSession) -> None:
    db.delete(session)
    db.flush()
