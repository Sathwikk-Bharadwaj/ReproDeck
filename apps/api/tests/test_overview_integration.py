"""Live PostgreSQL integration tests for GET /api/v1/overview."""

import os
import uuid
from collections.abc import Generator
from datetime import UTC, datetime

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.core.rate_limit import default_rate_limiter
from app.db.session import get_db
from app.main import create_app

_DEFAULT_PG = "postgresql+psycopg://reprodeck:reprodeck_dev_password@127.0.0.1:5433/reprodeck"
PG_URL = os.environ.get("TEST_DATABASE_URL", _DEFAULT_PG)
ORIGIN = {"Origin": "http://localhost:5173"}


def _pg_up(url: str) -> bool:
    try:
        eng = create_engine(url, connect_args={"connect_timeout": 2})
        with eng.connect() as conn:
            conn.execute(text("SELECT 1"))
        eng.dispose()
        return True
    except Exception:
        return False


pytestmark = pytest.mark.skipif(
    not _pg_up(PG_URL),
    reason="Live PostgreSQL unavailable.",
)


@pytest.fixture(scope="module")
def migrated() -> Generator[str, None, None]:
    cfg = Config("alembic.ini")
    os.environ["ALEMBIC_DATABASE_URL"] = PG_URL
    command.upgrade(cfg, "head")
    yield PG_URL


@pytest.fixture
def client(migrated: str) -> Generator[TestClient, None, None]:
    default_rate_limiter.reset()
    settings = Settings(
        app_env="test",
        database_url=migrated,
        key_hash_pepper="overview-test-pepper-at-least-32-chars",
        dashboard_origin="http://localhost:5173",
        log_level="WARNING",
    )
    engine = create_engine(migrated, future=True)
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    app = create_app(settings)

    def override_db() -> Generator[Session, None, None]:
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_settings] = lambda: settings
    with TestClient(app) as tc:
        yield tc
    engine.dispose()


def test_overview_empty_populated_and_isolated(client: TestClient) -> None:
    email_a = f"ov-a-{uuid.uuid4().hex[:8]}@example.test"
    email_b = f"ov-b-{uuid.uuid4().hex[:8]}@example.test"

    assert (
        client.post(
            "/api/v1/auth/register",
            json={"email": email_a, "password": "secure-password-123", "display_name": "Alice"},
            headers=ORIGIN,
        ).status_code
        == 201
    )
    empty = client.get("/api/v1/overview").json()
    assert empty["sessions_last_24h"] == 0
    assert empty["active_projects_count"] == 0

    proj = client.post(
        "/api/v1/projects",
        json={"name": "Checkout Staging", "environment": "staging", "allowed_origins": []},
        headers=ORIGIN,
    ).json()
    raw_key = client.post(
        f"/api/v1/projects/{proj['id']}/sdk-keys", json={"label": "k"}, headers=ORIGIN
    ).json()["raw_key"]

    now_iso = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    r_ing = client.post(
        "/api/v1/ingest/events",
        headers={"Authorization": f"Bearer {raw_key}"},
        json={
            "session_id": f"ses_ov_{uuid.uuid4().hex[:12]}",
            "sdk_version": "0.1.0",
            "events": [
                {
                    "event_id": f"evt_ov1_{uuid.uuid4().hex[:10]}",
                    "sequence_no": 1,
                    "event_type": "console.error",
                    "occurred_at": now_iso,
                    "payload_version": 1,
                    "data": {"error_type": "TypeError", "message": "boom"},
                },
                {
                    "event_id": f"evt_ov_bad_{uuid.uuid4().hex[:8]}",
                    "sequence_no": 2,
                    "event_type": "invalid.type",
                    "occurred_at": now_iso,
                    "payload_version": 1,
                    "data": {},
                },
            ],
        },
    )
    assert r_ing.status_code == 200
    assert r_ing.json()["accepted"] == 1
    assert r_ing.json()["rejected"] == 1

    ov = client.get("/api/v1/overview").json()
    assert ov["sessions_last_24h"] == 1
    assert ov["ingestion_rejected_last_24h"] == 1
    assert ov["connected_projects_count"] == 1
    assert ov["top_error_types"] == [
        {"event_type": "console.error", "error_type": "TypeError", "count": 1}
    ]

    # Bob in another workspace sees zero of Alice's metrics
    client.post("/api/v1/auth/logout", headers=ORIGIN)
    client.post(
        "/api/v1/auth/register",
        json={"email": email_b, "password": "secure-password-456", "display_name": "Bob"},
        headers=ORIGIN,
    )
    bob_ov = client.get("/api/v1/overview").json()
    assert bob_ov["sessions_last_24h"] == 0
    assert bob_ov["top_error_types"] == []
