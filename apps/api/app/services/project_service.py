"""Project management business rules with strict workspace isolation."""

import uuid
from datetime import UTC, datetime

from fastapi import status
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.project import Project
from app.models.user import User
from app.repositories import audit_repo, project_repo, workspace_repo
from app.schemas.project import ProjectCreateRequest, ProjectUpdateRequest


def list_projects(db: Session, user: User, *, include_archived: bool = False) -> list[Project]:
    return project_repo.list_for_user(db, user.id, include_archived=include_archived)


def get_project_or_404(db: Session, *, project_id: uuid.UUID, user: User) -> Project:
    """Return project only if user belongs to its workspace; return 404 otherwise."""
    project = project_repo.get_for_user(db, project_id=project_id, user_id=user.id)
    if project is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="PROJECT_NOT_FOUND",
            message="Project not found.",
        )
    return project


def create_project(db: Session, *, payload: ProjectCreateRequest, user: User) -> Project:
    if payload.workspace_id is not None:
        membership = workspace_repo.get_membership(
            db, workspace_id=payload.workspace_id, user_id=user.id
        )
        if membership is None:
            raise AppError(
                status_code=status.HTTP_404_NOT_FOUND,
                code="WORKSPACE_NOT_FOUND",
                message="Workspace not found.",
            )
        workspace_id = payload.workspace_id
    else:
        workspaces = workspace_repo.list_for_user(db, user.id)
        if not workspaces:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                code="NO_WORKSPACE",
                message="User does not belong to any workspace.",
            )
        workspace_id = workspaces[0][0].id

    project = project_repo.create_project(
        db,
        workspace_id=workspace_id,
        name=payload.name,
        environment=payload.environment,
        allowed_origins=payload.allowed_origins,
        retention_days=payload.retention_days,
    )
    audit_repo.record_event(
        db,
        workspace_id=workspace_id,
        project_id=project.id,
        actor_user_id=user.id,
        action="project.created",
        resource_type="project",
        resource_id=str(project.id),
        metadata={"environment": project.environment},
    )
    db.commit()
    db.refresh(project)
    return project


def update_project(
    db: Session,
    *,
    project_id: uuid.UUID,
    payload: ProjectUpdateRequest,
    user: User,
) -> Project:
    project = get_project_or_404(db, project_id=project_id, user=user)
    changed_fields: list[str] = []

    if payload.name is not None:
        project.name = payload.name
        changed_fields.append("name")
    if payload.allowed_origins is not None:
        project.allowed_origins = payload.allowed_origins
        changed_fields.append("allowed_origins")
    if payload.retention_days is not None:
        project.retention_days = payload.retention_days
        changed_fields.append("retention_days")
    if payload.archived is not None:
        project.archived_at = datetime.now(UTC) if payload.archived else None
        changed_fields.append("archived")

    if changed_fields:
        project.updated_at = datetime.now(UTC)
        audit_repo.record_event(
            db,
            workspace_id=project.workspace_id,
            project_id=project.id,
            actor_user_id=user.id,
            action="project.updated",
            resource_type="project",
            resource_id=str(project.id),
            metadata={"changed_fields": changed_fields},
        )
        db.commit()
        db.refresh(project)
    return project
