"""Project persistence queries — always scoped by verified workspace membership."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.project import Project
from app.models.workspace import WorkspaceMember


def create_project(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    name: str,
    environment: str,
    allowed_origins: list[str],
    retention_days: int,
) -> Project:
    project = Project(
        workspace_id=workspace_id,
        name=name,
        environment=environment,
        allowed_origins=allowed_origins,
        retention_days=retention_days,
    )
    db.add(project)
    db.flush()
    return project


def list_for_user(
    db: Session,
    user_id: uuid.UUID,
    *,
    include_archived: bool = False,
) -> list[Project]:
    stmt = (
        select(Project)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Project.workspace_id)
        .where(WorkspaceMember.user_id == user_id)
    )
    if not include_archived:
        stmt = stmt.where(Project.archived_at.is_(None))
    stmt = stmt.order_by(Project.created_at.desc())
    return list(db.execute(stmt).scalars().all())


def get_for_user(db: Session, *, project_id: uuid.UUID, user_id: uuid.UUID) -> Project | None:
    stmt = (
        select(Project)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Project.workspace_id)
        .where(Project.id == project_id, WorkspaceMember.user_id == user_id)
    )
    return db.execute(stmt).scalar_one_or_none()
