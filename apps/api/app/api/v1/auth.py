"""Authentication endpoints: register, login, logout, and current profile."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_client_ip, get_current_user, require_csrf
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.rate_limit import default_rate_limiter
from app.db.session import get_db
from app.models.user import User
from app.schemas.auth import AuthMeResponse, LoginRequest, RegisterRequest
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


def _set_session_cookie(response: Response, raw_token: str, settings: Settings) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        httponly=True,
        samesite="lax",
        secure=settings.session_cookie_secure,
        max_age=settings.session_ttl_hours * 3600,
        path="/",
    )


def _enforce_rate_limit(key: str, *, max_requests: int, window_seconds: int) -> None:
    result = default_rate_limiter.check(
        key, max_requests=max_requests, window_seconds=window_seconds
    )
    if not result.allowed:
        raise AppError(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            code="RATE_LIMITED",
            message="Too many authentication attempts. Please try again later.",
            headers={"Retry-After": str(result.retry_after_seconds)},
        )


@router.post(
    "/register",
    response_model=AuthMeResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthMeResponse:
    _enforce_rate_limit(
        f"auth:register:ip:{get_client_ip(request)}", max_requests=10, window_seconds=300
    )
    me, raw_token = auth_service.register_user(db, payload, settings)
    _set_session_cookie(response, raw_token, settings)
    return me


@router.post(
    "/login",
    response_model=AuthMeResponse,
    dependencies=[Depends(require_csrf)],
)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthMeResponse:
    client_ip = get_client_ip(request)
    _enforce_rate_limit(f"auth:login:ip:{client_ip}", max_requests=20, window_seconds=300)
    _enforce_rate_limit(f"auth:login:email:{payload.email}", max_requests=10, window_seconds=300)
    me, raw_token = auth_service.login_user(db, payload, settings)
    _set_session_cookie(response, raw_token, settings)
    return me


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
def logout(
    request: Request,
    response: Response,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    raw_token = request.cookies.get(settings.session_cookie_name)
    auth_service.logout_user(db, raw_token=raw_token, settings=settings)
    response.delete_cookie(
        key=settings.session_cookie_name,
        httponly=True,
        samesite="lax",
        secure=settings.session_cookie_secure,
        path="/",
    )


@router.get("/me", response_model=AuthMeResponse)
def me(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> AuthMeResponse:
    return auth_service.get_me(db, current_user)
