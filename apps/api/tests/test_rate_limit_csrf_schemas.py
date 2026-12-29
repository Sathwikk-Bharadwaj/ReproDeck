"""Unit tests for rate limiting, origin CSRF checks, and Phase 2 Pydantic validation."""

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.core.csrf import normalize_origin, verify_csrf_origin
from app.core.errors import register_exception_handlers
from app.core.rate_limit import InMemorySlidingWindowRateLimiter
from app.schemas.auth import RegisterRequest
from app.schemas.project import ProjectCreateRequest


def test_sliding_window_rate_limiter_enforces_cap_and_retry_after() -> None:
    limiter = InMemorySlidingWindowRateLimiter()
    assert limiter.check("ip:1", max_requests=2, window_seconds=60).allowed is True
    assert limiter.check("ip:1", max_requests=2, window_seconds=60).allowed is True
    blocked = limiter.check("ip:1", max_requests=2, window_seconds=60)
    assert blocked.allowed is False
    assert blocked.retry_after_seconds >= 1
    # Independent keys remain unaffected
    assert limiter.check("ip:2", max_requests=2, window_seconds=60).allowed is True


def test_normalize_origin_rejects_wildcards_paths_and_queries() -> None:
    assert normalize_origin("http://localhost:5174") == "http://localhost:5174"
    assert normalize_origin("HTTPS://App.Example.COM/") == "https://app.example.com"
    assert normalize_origin("*") is None
    assert normalize_origin("https://*.example.com") is None
    assert normalize_origin("https://app.example.com/path") is None
    assert normalize_origin("https://app.example.com?x=1") is None
    assert normalize_origin("javascript:alert(1)") is None


def test_csrf_origin_check_blocks_cross_origin_mutations() -> None:
    settings = Settings(app_env="test", dashboard_origin="http://localhost:5173")
    app = FastAPI()
    register_exception_handlers(app)

    @app.post("/mutate")
    def mutate(request: Request) -> dict[str, bool]:
        verify_csrf_origin(request, settings)
        return {"ok": True}

    with TestClient(app) as client:
        assert (
            client.post("/mutate", headers={"Origin": "http://localhost:5173"}).status_code == 200
        )
        bad = client.post("/mutate", headers={"Origin": "https://evil.example"})
        assert bad.status_code == 403
        assert bad.json()["error"]["code"] == "CSRF_ORIGIN_REJECTED"


def test_csrf_origin_check_requires_origin_in_production() -> None:
    settings = Settings(
        app_env="production",
        dashboard_origin="https://app.reprodeck.test",
        key_hash_pepper="p" * 40,
        replay_worker_token="r" * 40,
        session_cookie_secure=True,
    )
    app = FastAPI()
    register_exception_handlers(app)

    @app.post("/mutate")
    def mutate(request: Request) -> dict[str, bool]:
        verify_csrf_origin(request, settings)
        return {"ok": True}

    with TestClient(app) as client:
        missing = client.post("/mutate")
        assert missing.status_code == 403
        ok = client.post("/mutate", headers={"Origin": "https://app.reprodeck.test"})
        assert ok.status_code == 200


def test_register_and_project_schema_validation() -> None:
    req = RegisterRequest(
        email="  Alice@Example.COM ",
        password="very-strong-password",
        display_name=" Alice ",
    )
    assert req.email == "alice@example.com"
    assert req.display_name == "Alice"

    with pytest.raises(ValidationError):
        RegisterRequest(email="not-an-email", password="very-strong-password", display_name="A")

    with pytest.raises(ValidationError):
        RegisterRequest(email="a@b.com", password="short", display_name="A")

    proj = ProjectCreateRequest(
        name="Checkout Staging",
        environment="staging",
        allowed_origins=["http://localhost:5174/", "http://localhost:5174"],
    )
    assert proj.allowed_origins == ["http://localhost:5174"]

    with pytest.raises(ValidationError):
        ProjectCreateRequest(name="Bad", environment="staging", allowed_origins=["*"])

    with pytest.raises(ValidationError):
        ProjectCreateRequest(name="Bad", environment="staging", retention_days=999)
