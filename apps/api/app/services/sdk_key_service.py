"""SDK write-key issuance, rotation, and revocation service with audit logging."""

import uuid
from datetime import UTC, datetime

from fastapi import status
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import generate_sdk_write_key, hash_secret_token
from app.models.sdk_key import SdkKey
from app.models.user import User
from app.repositories import audit_repo, sdk_key_repo
from app.services import project_service


def list_keys(db: Session, *, project_id: uuid.UUID, user: User) -> list[SdkKey]:
    project_service.get_project_or_404(db, project_id=project_id, user=user)
    return sdk_key_repo.list_for_project(db, project_id)


def create_key(
    db: Session,
    *,
    project_id: uuid.UUID,
    label: str,
    user: User,
    settings: Settings,
) -> tuple[SdkKey, str]:
    project = project_service.get_project_or_404(db, project_id=project_id, user=user)
    raw_key, key_prefix = generate_sdk_write_key()
    key_hash = hash_secret_token(raw_key, settings.key_hash_pepper)
    sdk_key = sdk_key_repo.create_key(
        db,
        project_id=project.id,
        label=label,
        key_prefix=key_prefix,
        key_hash=key_hash,
    )
    audit_repo.record_event(
        db,
        workspace_id=project.workspace_id,
        project_id=project.id,
        actor_user_id=user.id,
        action="sdk_key.created",
        resource_type="sdk_key",
        resource_id=str(sdk_key.id),
        metadata={"key_prefix": key_prefix, "label": label},
    )
    db.commit()
    db.refresh(sdk_key)
    return sdk_key, raw_key


def revoke_key(
    db: Session,
    *,
    project_id: uuid.UUID,
    key_id: uuid.UUID,
    user: User,
) -> SdkKey:
    project = project_service.get_project_or_404(db, project_id=project_id, user=user)
    sdk_key = sdk_key_repo.get_for_project(db, key_id=key_id, project_id=project.id)
    if sdk_key is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SDK_KEY_NOT_FOUND",
            message="SDK key not found.",
        )
    if sdk_key.revoked_at is None:
        sdk_key_repo.revoke_key(db, sdk_key, now=datetime.now(UTC))
        audit_repo.record_event(
            db,
            workspace_id=project.workspace_id,
            project_id=project.id,
            actor_user_id=user.id,
            action="sdk_key.revoked",
            resource_type="sdk_key",
            resource_id=str(sdk_key.id),
            metadata={"key_prefix": sdk_key.key_prefix},
        )
        db.commit()
        db.refresh(sdk_key)
    return sdk_key


def rotate_key(
    db: Session,
    *,
    project_id: uuid.UUID,
    key_id: uuid.UUID,
    user: User,
    settings: Settings,
) -> tuple[SdkKey, str]:
    """Atomically revoke an existing key and issue a replacement key with the same label."""
    project = project_service.get_project_or_404(db, project_id=project_id, user=user)
    old_key = sdk_key_repo.get_for_project(db, key_id=key_id, project_id=project.id)
    if old_key is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SDK_KEY_NOT_FOUND",
            message="SDK key not found.",
        )

    now = datetime.now(UTC)
    if old_key.revoked_at is None:
        sdk_key_repo.revoke_key(db, old_key, now=now)

    raw_key, key_prefix = generate_sdk_write_key()
    key_hash = hash_secret_token(raw_key, settings.key_hash_pepper)
    new_key = sdk_key_repo.create_key(
        db,
        project_id=project.id,
        label=old_key.label,
        key_prefix=key_prefix,
        key_hash=key_hash,
    )
    audit_repo.record_event(
        db,
        workspace_id=project.workspace_id,
        project_id=project.id,
        actor_user_id=user.id,
        action="sdk_key.rotated",
        resource_type="sdk_key",
        resource_id=str(new_key.id),
        metadata={
            "replaced_key_id": str(old_key.id),
            "replaced_prefix": old_key.key_prefix,
            "new_prefix": key_prefix,
        },
    )
    db.commit()
    db.refresh(new_key)
    return new_key, raw_key
