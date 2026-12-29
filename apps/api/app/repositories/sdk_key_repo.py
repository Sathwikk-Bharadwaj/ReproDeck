"""SDK write-key persistence queries."""

import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.sdk_key import SdkKey


def create_key(
    db: Session,
    *,
    project_id: uuid.UUID,
    label: str,
    key_prefix: str,
    key_hash: str,
) -> SdkKey:
    sdk_key = SdkKey(
        project_id=project_id,
        label=label,
        key_prefix=key_prefix,
        key_hash=key_hash,
    )
    db.add(sdk_key)
    db.flush()
    return sdk_key


def list_for_project(db: Session, project_id: uuid.UUID) -> list[SdkKey]:
    stmt = select(SdkKey).where(SdkKey.project_id == project_id).order_by(SdkKey.created_at.desc())
    return list(db.execute(stmt).scalars().all())


def get_for_project(db: Session, *, key_id: uuid.UUID, project_id: uuid.UUID) -> SdkKey | None:
    return db.execute(
        select(SdkKey).where(SdkKey.id == key_id, SdkKey.project_id == project_id)
    ).scalar_one_or_none()


def get_active_by_hash(db: Session, *, key_hash: str) -> SdkKey | None:
    return db.execute(
        select(SdkKey).where(SdkKey.key_hash == key_hash, SdkKey.revoked_at.is_(None))
    ).scalar_one_or_none()


def revoke_key(db: Session, sdk_key: SdkKey, *, now: datetime) -> SdkKey:
    sdk_key.revoked_at = now
    db.flush()
    return sdk_key
