"""Project CRUD endpoints with server-side workspace authorization."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_csrf
from app.db.session import get_db
from app.models.user import User
from app.schemas.project import ProjectCreateRequest, ProjectOut, ProjectUpdateRequest
from app.services import project_service

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("", response_model=list[ProjectOut])
def list_projects(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    include_archived: bool = Query(default=False),
) -> list[ProjectOut]:
    projects = project_service.list_projects(db, current_user, include_archived=include_archived)
    return [ProjectOut.model_validate(p) for p in projects]


@router.post(
    "",
    response_model=ProjectOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_project(
    payload: ProjectCreateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ProjectOut:
    project = project_service.create_project(db, payload=payload, user=current_user)
    return ProjectOut.model_validate(project)


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(
    project_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ProjectOut:
    project = project_service.get_project_or_404(db, project_id=project_id, user=current_user)
    return ProjectOut.model_validate(project)


@router.patch(
    "/{project_id}",
    response_model=ProjectOut,
    dependencies=[Depends(require_csrf)],
)
def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ProjectOut:
    project = project_service.update_project(
        db, project_id=project_id, payload=payload, user=current_user
    )
    return ProjectOut.model_validate(project)
