"""Workspace and membership persistence queries."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.workspace import Workspace, WorkspaceMember


def create_workspace_with_owner(
    db: Session,
    *,
    name: str,
    owner_user_id: uuid.UUID,
) -> Workspace:
    workspace = Workspace(name=name, owner_user_id=owner_user_id)
    db.add(workspace)
    db.flush()
    membership = WorkspaceMember(workspace_id=workspace.id, user_id=owner_user_id, role="owner")
    db.add(membership)
    db.flush()
    return workspace


def list_for_user(db: Session, user_id: uuid.UUID) -> list[tuple[Workspace, str]]:
    stmt = (
        select(Workspace, WorkspaceMember.role)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .where(WorkspaceMember.user_id == user_id)
        .order_by(Workspace.created_at.asc())
    )
    return [(row[0], row[1]) for row in db.execute(stmt).all()]


def get_membership(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    user_id: uuid.UUID,
) -> WorkspaceMember | None:
    return db.execute(
        select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == workspace_id,
            WorkspaceMember.user_id == user_id,
        )
    ).scalar_one_or_none()
