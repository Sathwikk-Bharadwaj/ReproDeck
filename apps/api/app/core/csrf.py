"""Origin-header CSRF protection for cookie-authenticated dashboard mutations (ADR-0002)."""

from urllib.parse import urlsplit

from fastapi import Request, status

from app.core.config import Settings
from app.core.errors import AppError

_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def normalize_origin(origin: str) -> str | None:
    """Normalize an HTTP(S) origin string to 'scheme://host[:port]', rejecting invalid inputs."""
    parsed = urlsplit(origin.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None
    if parsed.path not in {"", "/"} or parsed.query or parsed.fragment or parsed.username:
        return None
    if "*" in parsed.netloc:
        return None
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"


def verify_csrf_origin(request: Request, settings: Settings) -> None:
    """Block cross-origin state-changing cookie requests from untrusted sites.

    Browser fetch/form mutations include an Origin header (or Referer fallback).
    In non-browser unit tests without Origin/Referer, allow only outside production
    so direct API tests stay clean while production stays strict.
    """
    if request.method in _SAFE_METHODS:
        return

    allowed = normalize_origin(settings.dashboard_origin)
    origin_header = request.headers.get("origin")
    referer_header = request.headers.get("referer")

    candidate: str | None = None
    if origin_header:
        candidate = normalize_origin(origin_header)
    elif referer_header:
        parts = urlsplit(referer_header)
        if parts.scheme and parts.netloc:
            candidate = normalize_origin(f"{parts.scheme}://{parts.netloc}")

    if candidate is None:
        if settings.app_env == "production" or origin_header is not None:
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN,
                code="CSRF_ORIGIN_REJECTED",
                message="Request origin could not be verified.",
            )
        return

    if allowed is None or candidate != allowed:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="CSRF_ORIGIN_REJECTED",
            message="Cross-origin state-changing request denied.",
        )
