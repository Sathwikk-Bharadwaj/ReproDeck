"""Dual CORS ASGI middleware isolating dashboard cookie auth from cross-origin ingestion.

- /api/v1/ingest/*: credentials=false, allows Authorization header. Per-project origin
  allowlist is strictly enforced inside the ingestion endpoint once the write key is known.
- All other paths: strict DASHBOARD_ORIGIN only, credentials=true.
"""

from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import PlainTextResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.csrf import normalize_origin

_INGEST_PREFIX = "/api/v1/ingest/"
_DASHBOARD_METHODS = "GET, POST, PATCH, PUT, DELETE, OPTIONS"
_DASHBOARD_HEADERS = "Content-Type, X-Request-ID"
_INGEST_METHODS = "POST, OPTIONS"
_INGEST_HEADERS = "Authorization, Content-Type, X-Request-ID"


class DualCORSMiddleware:
    """Apply separate security-boundary CORS policies for dashboard vs ingestion routes."""

    def __init__(self, app: ASGIApp, *, dashboard_origin: str) -> None:
        self.app = app
        self.dashboard_origin = normalize_origin(dashboard_origin) or dashboard_origin

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path: str = scope.get("path", "")
        method: str = scope.get("method", "GET").upper()
        headers = Headers(scope=scope)
        raw_origin = headers.get("origin")
        is_ingest = path.startswith(_INGEST_PREFIX)

        if not raw_origin:
            await self.app(scope, receive, send)
            return

        normalized_origin = normalize_origin(raw_origin)

        if is_ingest:
            cors_headers = self._ingest_headers(normalized_origin)
        else:
            cors_headers = self._dashboard_headers(normalized_origin)

        if method == "OPTIONS":
            status_code = 204 if cors_headers else 403
            response = PlainTextResponse("", status_code=status_code, headers=cors_headers)
            await response(scope, receive, send)
            return

        async def send_with_cors(message: Message) -> None:
            if message["type"] == "http.response.start" and cors_headers:
                mutable = MutableHeaders(scope=message)
                for key, value in cors_headers.items():
                    mutable[key] = value
            await send(message)

        await self.app(scope, receive, send_with_cors)

    def _ingest_headers(self, normalized_origin: str | None) -> dict[str, str]:
        if normalized_origin is None:
            return {}
        # Deliberately omit Access-Control-Allow-Credentials on ingestion routes.
        return {
            "Access-Control-Allow-Origin": normalized_origin,
            "Access-Control-Allow-Methods": _INGEST_METHODS,
            "Access-Control-Allow-Headers": _INGEST_HEADERS,
            "Access-Control-Expose-Headers": "X-Request-ID, Retry-After",
            "Access-Control-Max-Age": "600",
            "Vary": "Origin",
        }

    def _dashboard_headers(self, normalized_origin: str | None) -> dict[str, str]:
        if normalized_origin is None or normalized_origin != self.dashboard_origin:
            return {}
        return {
            "Access-Control-Allow-Origin": self.dashboard_origin,
            "Access-Control-Allow-Credentials": "true",
            "Access-Control-Allow-Methods": _DASHBOARD_METHODS,
            "Access-Control-Allow-Headers": _DASHBOARD_HEADERS,
            "Access-Control-Expose-Headers": "X-Request-ID, Retry-After",
            "Vary": "Origin",
        }
