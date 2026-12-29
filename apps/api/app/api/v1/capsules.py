"""Bug Capsule CRUD, timeline window, notes, and V1 authenticated share-link endpoints."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_csrf
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models.user import User
from app.schemas.capsule import (
    CapsuleCreateRequest,
    CapsuleDetailOut,
    CapsuleEventsResponse,
    CapsuleNoteCreateRequest,
    CapsuleNoteOut,
    CapsuleUpdateRequest,
    PaginatedCapsulesResponse,
    ShareLinkCreatedResponse,
    ShareLinkCreateRequest,
    ShareLinkOut,
)
from app.services import capsule_service

router = APIRouter(tags=["capsules"])


@router.post(
    "/capsules",
    response_model=CapsuleDetailOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_capsule(
    payload: CapsuleCreateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> CapsuleDetailOut:
    return capsule_service.create_capsule(db, payload=payload, user=current_user)


@router.get("/capsules", response_model=PaginatedCapsulesResponse)
def list_capsules(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    cursor: Annotated[str | None, Query()] = None,
    project_id: Annotated[uuid.UUID | None, Query()] = None,
    environment: Annotated[str | None, Query()] = None,
    severity: Annotated[str | None, Query()] = None,
    capsule_status: Annotated[str | None, Query(alias="status")] = None,
    q: Annotated[str | None, Query(max_length=120)] = None,
    time_from: Annotated[datetime | None, Query(alias="from")] = None,
    time_to: Annotated[datetime | None, Query(alias="to")] = None,
) -> PaginatedCapsulesResponse:
    return capsule_service.list_capsules(
        db,
        user=current_user,
        limit=limit,
        cursor=cursor,
        project_id=project_id,
        environment=environment,
        severity=severity,
        capsule_status=capsule_status,
        query_text=q,
        time_from=time_from,
        time_to=time_to,
    )


@router.get("/capsules/{capsule_id}", response_model=CapsuleDetailOut)
def get_capsule(
    capsule_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> CapsuleDetailOut:
    return capsule_service.get_capsule_detail(db, capsule_id=capsule_id, user=current_user)


@router.get("/capsules/{capsule_id}/events", response_model=CapsuleEventsResponse)
def get_capsule_events(
    capsule_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    cursor: Annotated[str | None, Query()] = None,
    order: Annotated[Literal["sequence", "occurred_at"], Query()] = "sequence",
    event_type: Annotated[str | None, Query()] = None,
) -> CapsuleEventsResponse:
    return capsule_service.get_capsule_events(
        db,
        capsule_id=capsule_id,
        user=current_user,
        limit=limit,
        cursor=cursor,
        order=order,
        event_type=event_type,
    )


@router.patch(
    "/capsules/{capsule_id}",
    response_model=CapsuleDetailOut,
    dependencies=[Depends(require_csrf)],
)
def update_capsule(
    capsule_id: uuid.UUID,
    payload: CapsuleUpdateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> CapsuleDetailOut:
    return capsule_service.update_capsule(
        db, capsule_id=capsule_id, payload=payload, user=current_user
    )


@router.delete(
    "/capsules/{capsule_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def delete_capsule(
    capsule_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> None:
    capsule_service.delete_capsule(db, capsule_id=capsule_id, user=current_user)


@router.post(
    "/capsules/{capsule_id}/notes",
    response_model=CapsuleNoteOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def add_capsule_note(
    capsule_id: uuid.UUID,
    payload: CapsuleNoteCreateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> CapsuleNoteOut:
    return capsule_service.add_note(db, capsule_id=capsule_id, payload=payload, user=current_user)


@router.get("/capsules/{capsule_id}/share-links", response_model=list[ShareLinkOut])
def list_share_links(
    capsule_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> list[ShareLinkOut]:
    return capsule_service.list_share_links(db, capsule_id=capsule_id, user=current_user)


@router.post(
    "/capsules/{capsule_id}/share-links",
    response_model=ShareLinkCreatedResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_share_link(
    capsule_id: uuid.UUID,
    payload: ShareLinkCreateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ShareLinkCreatedResponse:
    return capsule_service.create_share_link(
        db,
        capsule_id=capsule_id,
        expires_in_hours=payload.expires_in_hours,
        user=current_user,
        settings=settings,
    )


@router.delete(
    "/capsules/{capsule_id}/share-links/{link_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def revoke_share_link(
    capsule_id: uuid.UUID,
    link_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> None:
    capsule_service.revoke_share_link(db, capsule_id=capsule_id, link_id=link_id, user=current_user)


@router.get("/shared/capsules/{token}", response_model=CapsuleDetailOut)
def open_shared_capsule(
    token: str,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> CapsuleDetailOut:
    # Intentionally requires authenticated workspace membership (FR-09).
    return capsule_service.open_shared_capsule(
        db, raw_token=token, user=current_user, settings=settings
    )
