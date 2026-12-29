"""PostgreSQL queries for capsules, investigation notes, and authenticated share links."""

import uuid
from datetime import datetime

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.models.capsule import Capsule, CapsuleNote, CapsuleShareLink
from app.models.project import Project
from app.models.user import User
from app.models.workspace import WorkspaceMember


def get_capsule_with_project_for_user(
    db: Session,
    *,
    capsule_id: uuid.UUID,
    user_id: uuid.UUID,
) -> tuple[Capsule, Project] | None:
    stmt = (
        select(Capsule, Project)
        .join(Project, Project.id == Capsule.project_id)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Project.workspace_id)
        .where(Capsule.id == capsule_id, WorkspaceMember.user_id == user_id)
    )
    row = db.execute(stmt).first()
    return (row[0], row[1]) if row else None


def list_capsules_for_user(
    db: Session,
    *,
    user_id: uuid.UUID,
    limit: int,
    cursor_ts: datetime | None,
    cursor_id: uuid.UUID | None,
    project_id: uuid.UUID | None = None,
    environment: str | None = None,
    severity: str | None = None,
    status: str | None = None,
    query_text: str | None = None,
    time_from: datetime | None = None,
    time_to: datetime | None = None,
) -> list[tuple[Capsule, Project]]:
    stmt = (
        select(Capsule, Project)
        .join(Project, Project.id == Capsule.project_id)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Project.workspace_id)
        .where(WorkspaceMember.user_id == user_id)
    )
    if project_id is not None:
        stmt = stmt.where(Capsule.project_id == project_id)
    if environment:
        stmt = stmt.where(Project.environment == environment)
    if severity:
        stmt = stmt.where(Capsule.severity == severity)
    if status:
        stmt = stmt.where(Capsule.status == status)
    if time_from is not None:
        stmt = stmt.where(Capsule.created_at >= time_from)
    if time_to is not None:
        stmt = stmt.where(Capsule.created_at <= time_to)
    if query_text:
        pattern = f"%{query_text.strip()}%"
        stmt = stmt.where(
            or_(
                Capsule.title.ilike(pattern),
                Capsule.summary.ilike(pattern),
                Capsule.ticket_ref.ilike(pattern),
                Capsule.original_session_ref.ilike(pattern),
            )
        )
    if cursor_ts is not None and cursor_id is not None:
        stmt = stmt.where(
            or_(
                Capsule.created_at < cursor_ts,
                and_(Capsule.created_at == cursor_ts, Capsule.id < cursor_id),
            )
        )

    stmt = stmt.order_by(Capsule.created_at.desc(), Capsule.id.desc()).limit(limit + 1)
    return [(row[0], row[1]) for row in db.execute(stmt).all()]


def list_notes_for_capsule(
    db: Session, capsule_id: uuid.UUID
) -> list[tuple[CapsuleNote, str | None]]:
    stmt = (
        select(CapsuleNote, User.display_name)
        .outerjoin(User, User.id == CapsuleNote.author_id)
        .where(CapsuleNote.capsule_id == capsule_id)
        .order_by(CapsuleNote.created_at.asc())
    )
    return [(row[0], row[1]) for row in db.execute(stmt).all()]


def mark_capsules_session_deleted(
    db: Session,
    *,
    session_id: uuid.UUID,
    now: datetime,
) -> int:
    """Stamp linked capsules BEFORE deleting the raw session so evidence honesty survives."""
    capsules = list(
        db.execute(select(Capsule).where(Capsule.session_id == session_id)).scalars().all()
    )
    reason = "Underlying session was deleted; raw event timeline is unavailable."
    for cap in capsules:
        cap.session_deleted_at = now
        cap.completeness_status = "partial"
        reasons = list(cap.completeness_reasons)
        if reason not in reasons:
            reasons.append(reason)
        cap.completeness_reasons = reasons
        cap.updated_at = now
    db.flush()
    return len(capsules)


def list_share_links(db: Session, capsule_id: uuid.UUID) -> list[CapsuleShareLink]:
    stmt = (
        select(CapsuleShareLink)
        .where(CapsuleShareLink.capsule_id == capsule_id)
        .order_by(CapsuleShareLink.created_at.desc())
    )
    return list(db.execute(stmt).scalars().all())


def get_share_link_by_id(
    db: Session, *, capsule_id: uuid.UUID, link_id: uuid.UUID
) -> CapsuleShareLink | None:
    return db.execute(
        select(CapsuleShareLink).where(
            CapsuleShareLink.id == link_id,
            CapsuleShareLink.capsule_id == capsule_id,
        )
    ).scalar_one_or_none()


def get_active_share_capsule_for_user(
    db: Session,
    *,
    token_hash: str,
    user_id: uuid.UUID,
    now: datetime,
) -> tuple[Capsule, Project] | None:
    stmt = (
        select(Capsule, Project)
        .join(CapsuleShareLink, CapsuleShareLink.capsule_id == Capsule.id)
        .join(Project, Project.id == Capsule.project_id)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Project.workspace_id)
        .where(
            CapsuleShareLink.token_hash == token_hash,
            CapsuleShareLink.revoked_at.is_(None),
            or_(
                CapsuleShareLink.expires_at.is_(None),
                CapsuleShareLink.expires_at > now,
            ),
            WorkspaceMember.user_id == user_id,
        )
    )
    row = db.execute(stmt).first()
    return (row[0], row[1]) if row else None
