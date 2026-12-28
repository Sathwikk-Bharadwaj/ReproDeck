"""Health endpoint tests covering liveness, readiness success, and DB failure."""

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    settings = Settings(app_env="test", log_level="WARNING")
    app = create_app(settings)
    with TestClient(app) as test_client:
        yield test_client


def test_health_live_returns_ok_and_request_id(client: TestClient) -> None:
    resp = client.get("/api/v1/health/live")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["service"] == "reprodeck-api"
    assert body["timestamp"].endswith("Z")
    assert resp.headers["X-Request-ID"].startswith("req_")


def test_health_live_preserves_valid_incoming_request_id(client: TestClient) -> None:
    resp = client.get("/api/v1/health/live", headers={"X-Request-ID": "req_custom_12345"})
    assert resp.status_code == 200
    assert resp.headers["X-Request-ID"] == "req_custom_12345"


def test_health_live_replaces_unsafe_incoming_request_id(client: TestClient) -> None:
    resp = client.get("/api/v1/health/live", headers={"X-Request-ID": "bad id!<script>"})
    assert resp.status_code == 200
    assert resp.headers["X-Request-ID"].startswith("req_")
    assert "script" not in resp.headers["X-Request-ID"]


def test_health_ready_returns_200_when_db_ok(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("app.api.v1.health.check_db_connection", lambda: (True, None))
    resp = client.get("/api/v1/health/ready")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ready"
    assert resp.json()["database"] == "ok"


def test_health_ready_returns_503_when_db_unavailable(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        "app.api.v1.health.check_db_connection",
        lambda: (False, "database_unreachable"),
    )
    resp = client.get("/api/v1/health/ready")
    assert resp.status_code == 503
    body = resp.json()
    assert body["status"] == "degraded"
    assert body["database"] == "unavailable"
    assert body["reason"] == "database_unreachable"
