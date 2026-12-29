"""FastAPI application factory for the ReproDeck modular monolith."""

import logging
import re
import time
import uuid
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request, Response

from app.api.v1.router import api_v1_router
from app.core.config import Settings, get_settings
from app.core.cors import DualCORSMiddleware
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging
from app.core.request_context import request_id_var

logger = logging.getLogger("reprodeck.http")

_SAFE_REQUEST_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def create_app(settings: Settings | None = None) -> FastAPI:
    """Construct and configure the FastAPI application instance."""
    cfg = settings or get_settings()
    configure_logging(cfg.log_level)

    app = FastAPI(
        title=cfg.app_name,
        version="0.1.0",
        docs_url="/docs" if cfg.app_env != "production" else None,
        redoc_url=None,
    )

    # Separate CORS policies: credentials=False for /api/v1/ingest/* vs strict dashboard origin.
    app.add_middleware(DualCORSMiddleware, dashboard_origin=cfg.dashboard_origin)

    @app.middleware("http")
    async def request_context_middleware(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        incoming = request.headers.get("X-Request-ID", "").strip()
        req_id = incoming if _SAFE_REQUEST_ID.match(incoming) else f"req_{uuid.uuid4().hex}"
        token = request_id_var.set(req_id)
        started = time.perf_counter()
        try:
            response = await call_next(request)
            duration_ms = round((time.perf_counter() - started) * 1000, 2)
            response.headers["X-Request-ID"] = req_id
            logger.info(
                "http_request",
                extra={
                    "method": request.method,
                    "path": request.url.path,
                    "status_code": response.status_code,
                    "duration_ms": duration_ms,
                },
            )
            return response
        finally:
            request_id_var.reset(token)

    register_exception_handlers(app)
    app.include_router(api_v1_router)
    return app


app = create_app()
