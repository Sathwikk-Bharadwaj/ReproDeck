"""Session and event query endpoints with pagination and workspace authorization."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_csrf
from app.db.session import get_db
from app.models.user import User
from app.schemas.ingest import (
    PaginatedEventsResponse,
    PaginatedSessionsResponse,
    SessionDetailOut,
)
from app.services import session_service

router = APIRouter(tags=["sessions"])


@router.get("/projects/{project_id}/sessions", response_model=PaginatedSessionsResponse)
def list_project_sessions(
    project_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    limit: int = Query(default=50, ge=1, le=200),
    cursor: str | None = Query(default=None),
) -> PaginatedSessionsResponse:
    return session_service.list_project_sessions(
        db,
        project_id=project_id,
        user=current_user,
        limit=limit,
        cursor=cursor,
    )


@router.get("/sessions/{session_id}", response_model=SessionDetailOut)
def get_session(
    session_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> SessionDetailOut:
    return session_service.get_session_detail(db, session_id=session_id, user=current_user)


@router.get("/sessions/{session_id}/events", response_model=PaginatedEventsResponse)
def list_session_events(
    session_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    cursor: Annotated[str | None, Query()] = None,
    event_type: Annotated[str | None, Query()] = None,
    order: Annotated[Literal["sequence", "occurred_at"], Query()] = "sequence",
    time_from: Annotated[datetime | None, Query(alias="from")] = None,
    time_to: Annotated[datetime | None, Query(alias="to")] = None,
) -> PaginatedEventsResponse:
    return session_service.list_session_events(
        db,
        session_id=session_id,
        user=current_user,
        limit=limit,
        cursor=cursor,
        event_type=event_type,
        order=order,
        time_from=time_from,
        time_to=time_to,
    )


@router.delete(
    "/sessions/{session_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def delete_session(
    session_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> None:
    session_service.delete_session(db, session_id=session_id, user=current_user)
