"""Workspace listing endpoint."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.repositories import workspace_repo
from app.schemas.auth import WorkspaceSummary

router = APIRouter(prefix="/workspaces", tags=["workspaces"])


@router.get("", response_model=list[WorkspaceSummary])
def list_workspaces(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> list[WorkspaceSummary]:
    rows = workspace_repo.list_for_user(db, current_user.id)
    return [
        WorkspaceSummary(id=ws.id, name=ws.name, role=role, created_at=ws.created_at)
        for ws, role in rows
    ]
