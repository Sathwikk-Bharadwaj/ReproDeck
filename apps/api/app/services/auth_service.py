"""Authentication and opaque session lifecycle service (ADR-0002, ADR-0004)."""

from datetime import UTC, datetime, timedelta

from fastapi import status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import (
    generate_session_token,
    hash_password,
    hash_secret_token,
    verify_dummy_password,
    verify_password,
)
from app.models.user import User
from app.repositories import user_repo, workspace_repo
from app.schemas.auth import (
    AuthMeResponse,
    LoginRequest,
    RegisterRequest,
    UserOut,
    WorkspaceSummary,
)


def _build_me_response(db: Session, user: User) -> AuthMeResponse:
    rows = workspace_repo.list_for_user(db, user.id)
    workspaces = [
        WorkspaceSummary(
            id=ws.id,
            name=ws.name,
            role=role,
            created_at=ws.created_at,
        )
        for ws, role in rows
    ]
    return AuthMeResponse(user=UserOut.model_validate(user), workspaces=workspaces)


def register_user(
    db: Session,
    payload: RegisterRequest,
    settings: Settings,
) -> tuple[AuthMeResponse, str]:
    """Create a user, personal default workspace, owner membership, and opaque session."""
    if user_repo.get_by_email(db, payload.email) is not None:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="EMAIL_ALREADY_EXISTS",
            message="An account with this email already exists.",
        )

    pw_hash = hash_password(payload.password)
    raw_token = generate_session_token()
    token_hash = hash_secret_token(raw_token, settings.key_hash_pepper)
    expires_at = datetime.now(UTC) + timedelta(hours=settings.session_ttl_hours)

    try:
        user = user_repo.create_user(
            db,
            email=payload.email,
            password_hash=pw_hash,
            display_name=payload.display_name,
        )
        workspace_name = payload.workspace_name or f"{payload.display_name}'s Workspace"
        workspace_repo.create_workspace_with_owner(db, name=workspace_name, owner_user_id=user.id)
        user_repo.create_session(db, user_id=user.id, token_hash=token_hash, expires_at=expires_at)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="EMAIL_ALREADY_EXISTS",
            message="An account with this email already exists.",
        ) from exc

    db.refresh(user)
    return _build_me_response(db, user), raw_token


def login_user(
    db: Session,
    payload: LoginRequest,
    settings: Settings,
) -> tuple[AuthMeResponse, str]:
    """Authenticate email + password with Argon2id and create a new opaque DB session."""
    user = user_repo.get_by_email(db, payload.email)
    if user is None:
        verify_dummy_password(payload.password)
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="INVALID_CREDENTIALS",
            message="Invalid email or password.",
        )

    if not verify_password(payload.password, user.password_hash):
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="INVALID_CREDENTIALS",
            message="Invalid email or password.",
        )

    raw_token = generate_session_token()
    token_hash = hash_secret_token(raw_token, settings.key_hash_pepper)
    expires_at = datetime.now(UTC) + timedelta(hours=settings.session_ttl_hours)
    user_repo.create_session(db, user_id=user.id, token_hash=token_hash, expires_at=expires_at)
    db.commit()
    return _build_me_response(db, user), raw_token


def logout_user(db: Session, *, raw_token: str | None, settings: Settings) -> None:
    """Revoke active session token if present (idempotent)."""
    if not raw_token:
        return
    token_hash = hash_secret_token(raw_token, settings.key_hash_pepper)
    user_repo.revoke_session_by_hash(db, token_hash=token_hash, now=datetime.now(UTC))
    db.commit()


def get_me(db: Session, user: User) -> AuthMeResponse:
    return _build_me_response(db, user)
