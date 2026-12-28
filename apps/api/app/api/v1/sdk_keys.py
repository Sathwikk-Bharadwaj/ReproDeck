"""SDK write-key management endpoints (raw key shown once only)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_csrf
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models.user import User
from app.schemas.sdk_key import SdkKeyCreatedResponse, SdkKeyCreateRequest, SdkKeyOut
from app.services import sdk_key_service

router = APIRouter(prefix="/projects/{project_id}/sdk-keys", tags=["sdk-keys"])


@router.get("", response_model=list[SdkKeyOut])
def list_sdk_keys(
    project_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> list[SdkKeyOut]:
    keys = sdk_key_service.list_keys(db, project_id=project_id, user=current_user)
    return [SdkKeyOut.model_validate(k) for k in keys]


@router.post(
    "",
    response_model=SdkKeyCreatedResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def create_sdk_key(
    project_id: uuid.UUID,
    payload: SdkKeyCreateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SdkKeyCreatedResponse:
    sdk_key, raw_key = sdk_key_service.create_key(
        db, project_id=project_id, label=payload.label, user=current_user, settings=settings
    )
    return SdkKeyCreatedResponse(key=SdkKeyOut.model_validate(sdk_key), raw_key=raw_key)


@router.post(
    "/{key_id}/rotate",
    response_model=SdkKeyCreatedResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def rotate_sdk_key(
    project_id: uuid.UUID,
    key_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SdkKeyCreatedResponse:
    new_key, raw_key = sdk_key_service.rotate_key(
        db, project_id=project_id, key_id=key_id, user=current_user, settings=settings
    )
    return SdkKeyCreatedResponse(key=SdkKeyOut.model_validate(new_key), raw_key=raw_key)


@router.post(
    "/{key_id}/revoke",
    response_model=SdkKeyOut,
    dependencies=[Depends(require_csrf)],
)
def revoke_sdk_key(
    project_id: uuid.UUID,
    key_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> SdkKeyOut:
    sdk_key = sdk_key_service.revoke_key(
        db, project_id=project_id, key_id=key_id, user=current_user
    )
    return SdkKeyOut.model_validate(sdk_key)
