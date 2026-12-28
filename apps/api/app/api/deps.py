"""Shared FastAPI dependencies for authentication, CSRF checks, and client IP extraction."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, Request, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf_origin
from app.core.errors import AppError
from app.core.security import hash_secret_token
from app.db.session import get_db
from app.models.user import User
from app.repositories import user_repo


def get_client_ip(request: Request) -> str:
    """Return remote client host (proxy forwarding should only be trusted behind a known proxy)."""
    return request.client.host if request.client else "unknown"


def require_csrf(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Validate Origin header on cookie-authenticated dashboard mutations."""
    verify_csrf_origin(request, settings)


def get_current_user(
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> User:
    """Authenticate dashboard user strictly via opaque HttpOnly session cookie.

    SDK write keys (Authorization: Bearer ...) are deliberately ignored here and
    cannot access any dashboard route.
    """
    raw_token = request.cookies.get(settings.session_cookie_name)
    if not raw_token:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="AUTHENTICATION_REQUIRED",
            message="Sign in to access this resource.",
        )

    token_hash = hash_secret_token(raw_token, settings.key_hash_pepper)
    result = user_repo.get_active_session_by_hash(db, token_hash=token_hash, now=datetime.now(UTC))
    if result is None:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="INVALID_SESSION",
            message="Your session has expired or is invalid. Please sign in again.",
        )
    return result[1]
