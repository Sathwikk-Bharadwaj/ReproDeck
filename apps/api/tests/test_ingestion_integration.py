"""Live PostgreSQL integration tests for Phase 3 ingestion, idempotency, and session queries."""

import copy
import json
import os
import uuid
from collections.abc import Generator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.core.rate_limit import default_rate_limiter
from app.db.session import get_db
from app.main import create_app
from app.models import AuditLog, Event

REPO_ROOT = Path(__file__).resolve().parents[3]
FIXTURES_DIR = REPO_ROOT / "tests" / "fixtures"
_DEFAULT_PG = "postgresql+psycopg://reprodeck:reprodeck_dev_password@127.0.0.1:5433/reprodeck"
DASHBOARD_ORIGIN = {"Origin": "http://localhost:5173"}


def _postgres_url() -> str:
    return os.environ.get("TEST_DATABASE_URL", _DEFAULT_PG)


def _postgres_available(url: str) -> bool:
    try:
        eng = create_engine(url, connect_args={"connect_timeout": 2})
        with eng.connect() as conn:
            conn.execute(text("SELECT 1"))
        eng.dispose()
        return True
    except Exception:
        return False


PG_URL = _postgres_url()
PG_AVAILABLE = _postgres_available(PG_URL)

pytestmark = pytest.mark.skipif(
    not PG_AVAILABLE,
    reason="Live PostgreSQL unavailable; start docker compose up -d or set TEST_DATABASE_URL.",
)


@pytest.fixture(scope="module")
def migrated_pg() -> Generator[str, None, None]:
    cfg = Config("alembic.ini")
    os.environ["ALEMBIC_DATABASE_URL"] = PG_URL
    command.upgrade(cfg, "head")
    command.downgrade(cfg, "0001_phase2_backend_core")
    command.upgrade(cfg, "head")
    yield PG_URL


@pytest.fixture
def settings() -> Settings:
    return Settings(
        app_env="test",
        database_url=PG_URL,
        key_hash_pepper="ingest-test-pepper-at-least-32-chars-long",
        dashboard_origin="http://localhost:5173",
        log_level="WARNING",
    )


@pytest.fixture
def env(
    migrated_pg: str,
    settings: Settings,
) -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
    default_rate_limiter.reset()
    engine = create_engine(migrated_pg, future=True)
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    app = create_app(settings)

    def override_get_db() -> Generator[Session, None, None]:
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = lambda: settings

    with TestClient(app) as tc:
        yield tc, factory
    engine.dispose()


def _create_user_project_key(
    client: TestClient,
    *,
    prefix: str,
    allowed_origins: list[str] | None = None,
) -> tuple[str, str]:
    email = f"{prefix}-{uuid.uuid4().hex[:8]}@example.test"
    r_reg = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "secure-password-123", "display_name": prefix},
        headers=DASHBOARD_ORIGIN,
    )
    assert r_reg.status_code == 201
    r_proj = client.post(
        "/api/v1/projects",
        json={
            "name": f"Proj {prefix}",
            "environment": "staging",
            "allowed_origins": allowed_origins or [],
        },
        headers=DASHBOARD_ORIGIN,
    )
    assert r_proj.status_code == 201
    project_id = r_proj.json()["id"]
    r_key = client.post(
        f"/api/v1/projects/{project_id}/sdk-keys",
        json={"label": "SDK test key"},
        headers=DASHBOARD_ORIGIN,
    )
    assert r_key.status_code == 201
    return project_id, r_key.json()["raw_key"]


def test_ingest_valid_duplicate_partial_and_query_flow(
    env: tuple[TestClient, sessionmaker[Session]],
) -> None:
    client, factory = env
    project_id, raw_key = _create_user_project_key(
        client, prefix="ing", allowed_origins=["http://localhost:5174"]
    )
    ingest_headers = {"Authorization": f"Bearer {raw_key}", "Origin": "http://localhost:5174"}

    # 1. Valid checkout batch
    valid_fixture = json.loads((FIXTURES_DIR / "valid-checkout-batch.json").read_text("utf-8"))
    batch = copy.deepcopy(valid_fixture["batch"])
    batch["session_id"] = f"ses_{uuid.uuid4().hex[:16]}"
    r1 = client.post("/api/v1/ingest/events", json=batch, headers=ingest_headers)
    assert r1.status_code == 200
    assert r1.json()["accepted"] == 6
    assert r1.json()["duplicates"] == 0
    assert r1.json()["rejected"] == 0

    # 2. Retrying same batch is idempotent (0 accepted, 6 duplicates)
    r2 = client.post("/api/v1/ingest/events", json=batch, headers=ingest_headers)
    assert r2.status_code == 200
    assert r2.json()["accepted"] == 0
    assert r2.json()["duplicates"] == 6
    assert r2.json()["rejected"] == 0

    # 3. Verify sessions & cursor-paginated event timeline
    r_sessions = client.get(f"/api/v1/projects/{project_id}/sessions")
    assert r_sessions.status_code == 200
    assert len(r_sessions.json()["items"]) == 1
    session_id = r_sessions.json()["items"][0]["id"]
    assert r_sessions.json()["items"][0]["event_count"] == 6
    assert r_sessions.json()["items"][0]["error_count"] == 1
    assert r_sessions.json()["items"][0]["completeness_status"] == "complete"

    page1 = client.get(f"/api/v1/sessions/{session_id}/events?limit=2")
    assert page1.status_code == 200
    assert [e["sequence_no"] for e in page1.json()["items"]] == [1, 2]
    assert page1.json()["has_more"] is True

    page2 = client.get(
        f"/api/v1/sessions/{session_id}/events?limit=10&cursor={page1.json()['next_cursor']}"
    )
    assert page2.status_code == 200
    assert [e["sequence_no"] for e in page2.json()["items"]] == [3, 4, 5, 6]
    assert page2.json()["has_more"] is False

    # Filter by event_type
    errs = client.get(f"/api/v1/sessions/{session_id}/events?event_type=console.error")
    assert errs.status_code == 200
    assert len(errs.json()["items"]) == 1

    # 4. Partial invalid batch isolates bad events without corrupting valid one
    partial_fixture = json.loads((FIXTURES_DIR / "partial-invalid-batch.json").read_text("utf-8"))
    mixed = copy.deepcopy(partial_fixture["batch"])
    mixed["session_id"] = f"ses_{uuid.uuid4().hex[:16]}"
    r_mix = client.post("/api/v1/ingest/events", json=mixed, headers=ingest_headers)
    assert r_mix.status_code == 200
    assert r_mix.json()["accepted"] == 1
    assert r_mix.json()["rejected"] == 3
    assert "rejected_events" in r_mix.json()["warnings"]

    # 5. Disallowed Origin rejected when project configures allowed_origins
    r_bad_origin = client.post(
        "/api/v1/ingest/events",
        json=batch,
        headers={"Authorization": f"Bearer {raw_key}", "Origin": "https://evil.example"},
    )
    assert r_bad_origin.status_code == 403

    # 6. All-invalid batch returns 422
    r_all_bad = client.post(
        "/api/v1/ingest/events",
        json={
            "session_id": f"ses_{uuid.uuid4().hex[:16]}",
            "sdk_version": "0.1.0",
            "events": [
                {
                    "event_id": "evt_all_bad_0001",
                    "sequence_no": 1,
                    "event_type": "dom.snapshot",
                    "occurred_at": "2026-12-29T10:00:00Z",
                    "payload_version": 1,
                    "data": {},
                }
            ],
        },
        headers=ingest_headers,
    )
    assert r_all_bad.status_code == 422
    assert r_all_bad.json()["error"]["code"] == "INVALID_EVENT_BATCH"

    # 7. Oversized body (>256 KiB) rejected with 413
    oversized = "x" * (270 * 1024)
    r_big = client.post(
        "/api/v1/ingest/events",
        content=oversized,
        headers={**ingest_headers, "Content-Type": "application/json"},
    )
    assert r_big.status_code == 413

    # 8. Delete session cascades events and writes audit log
    r_del = client.delete(f"/api/v1/sessions/{session_id}", headers=DASHBOARD_ORIGIN)
    assert r_del.status_code == 204
    with factory() as db:
        remaining = db.execute(
            select(func.count(Event.id)).where(Event.session_id == session_id)
        ).scalar_one()
        assert remaining == 0
        actions = list(
            db.execute(
                select(AuditLog.action).where(AuditLog.resource_id == str(session_id))
            ).scalars()
        )
        assert "session.deleted" in actions


def test_cross_project_client_id_isolation_and_idor(
    env: tuple[TestClient, sessionmaker[Session]],
) -> None:
    client, _ = env
    proj_a, key_a = _create_user_project_key(client, prefix="projA")
    client.post("/api/v1/auth/logout", headers=DASHBOARD_ORIGIN)
    proj_b, key_b = _create_user_project_key(client, prefix="projB")

    shared_session = f"ses_shared_{uuid.uuid4().hex[:12]}"
    shared_event = f"evt_shared_{uuid.uuid4().hex[:12]}"
    payload = {
        "session_id": shared_session,
        "sdk_version": "0.1.0",
        "events": [
            {
                "event_id": shared_event,
                "sequence_no": 1,
                "event_type": "page.view",
                "occurred_at": "2026-12-29T10:00:00Z",
                "payload_version": 1,
                "data": {"route": "/home"},
            }
        ],
    }

    # Both projects accept the exact same client_session_id and client_event_id cleanly
    ra = client.post(
        "/api/v1/ingest/events", json=payload, headers={"Authorization": f"Bearer {key_a}"}
    )
    rb = client.post(
        "/api/v1/ingest/events", json=payload, headers={"Authorization": f"Bearer {key_b}"}
    )
    assert ra.status_code == 200 and ra.json()["accepted"] == 1
    assert rb.status_code == 200 and rb.json()["accepted"] == 1

    # Currently logged in as B: accessing A's project sessions returns 404
    assert client.get(f"/api/v1/projects/{proj_a}/sessions").status_code == 404
    b_sessions = client.get(f"/api/v1/projects/{proj_b}/sessions").json()["items"]
    assert len(b_sessions) == 1

    # Revoking key_b immediately blocks ingestion with 401
    key_id_b = client.get(f"/api/v1/projects/{proj_b}/sdk-keys").json()[0]["id"]
    client.post(f"/api/v1/projects/{proj_b}/sdk-keys/{key_id_b}/revoke", headers=DASHBOARD_ORIGIN)
    r_rev = client.post(
        "/api/v1/ingest/events", json=payload, headers={"Authorization": f"Bearer {key_b}"}
    )
    assert r_rev.status_code == 401


def test_sequence_gaps_env_mismatch_redaction_skew_and_seq_conflict(
    env: tuple[TestClient, sessionmaker[Session]],
) -> None:
    client, _ = env
    project_id, raw_key = _create_user_project_key(client, prefix="edge")
    headers = {"Authorization": f"Bearer {raw_key}"}
    ses_id = f"ses_edge_{uuid.uuid4().hex[:12]}"
    future_ts = (datetime.now(UTC) + timedelta(hours=2)).isoformat().replace("+00:00", "Z")

    payload = {
        "session_id": ses_id,
        "sdk_version": "0.1.0",
        "environment": "production",  # mismatches project's staging label
        "dropped_events_count": 2,
        "events": [
            {
                "event_id": f"evt_e1_{uuid.uuid4().hex[:10]}",
                "sequence_no": 1,
                "event_type": "network.completed",
                "occurred_at": None,  # missing timestamp -> estimated
                "payload_version": 1,
                "data": {
                    "method": "GET",
                    "url": "https://app.test/users/alice@example.com?token=secret123#frag",
                    "status": 200,
                    "duration_ms": 95,
                },
            },
            {
                "event_id": f"evt_e3_{uuid.uuid4().hex[:10]}",
                "sequence_no": 3,  # gap at seq 2!
                "event_type": "console.error",
                "occurred_at": future_ts,  # future clock skew
                "payload_version": 1,
                "data": {
                    "error_type": "Error",
                    "message": "Auth failed Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig password=pw1",
                },
            },
        ],
    }

    r1 = client.post("/api/v1/ingest/events", json=payload, headers=headers)
    assert r1.status_code == 200
    body = r1.json()
    assert body["accepted"] == 2
    for warning in (
        "environment_mismatch",
        "clock_skew_detected",
        "sdk_dropped_events",
        "sequence_gap_detected",
    ):
        assert warning in body["warnings"]

    # New event_id reusing already-occupied sequence_no 1 is isolated cleanly
    r_conf = client.post(
        "/api/v1/ingest/events",
        json={
            "session_id": ses_id,
            "sdk_version": "0.1.0",
            "events": [
                {
                    "event_id": f"evt_dupseq_{uuid.uuid4().hex[:10]}",
                    "sequence_no": 1,
                    "event_type": "page.view",
                    "occurred_at": "2026-12-29T10:00:00Z",
                    "payload_version": 1,
                    "data": {"route": "/dup"},
                },
                {
                    "event_id": f"evt_ok4_{uuid.uuid4().hex[:10]}",
                    "sequence_no": 4,
                    "event_type": "page.view",
                    "occurred_at": "2026-12-29T10:00:01Z",
                    "payload_version": 1,
                    "data": {"route": "/ok"},
                },
            ],
        },
        headers=headers,
    )
    assert r_conf.status_code == 200
    assert r_conf.json()["accepted"] == 1
    assert r_conf.json()["rejected"] == 1
    assert r_conf.json()["errors"][0]["reason"] == "duplicate_sequence_no"

    session_item = client.get(f"/api/v1/projects/{project_id}/sessions").json()["items"][0]
    detail = client.get(f"/api/v1/sessions/{session_item['id']}").json()
    assert detail["completeness_status"] == "partial"
    assert detail["sequence_gaps"] == {"missing_count": 1, "missing_sample": [2]}

    events = client.get(f"/api/v1/sessions/{session_item['id']}/events").json()["items"]
    assert [e["sequence_no"] for e in events] == [1, 3, 4]
    assert events[0]["timestamp_estimated"] is True
    assert "secret123" not in events[0]["data_json"]["url"]
    assert "alice@example.com" not in events[0]["data_json"]["url"]
    assert "frag" not in events[0]["data_json"]["url"]
    assert events[1]["timestamp_estimated"] is True
    assert "eyJhbGciOiJIUzI1NiJ9" not in events[1]["data_json"]["message"]
    assert "pw1" not in events[1]["data_json"]["message"]
    assert events[1]["data_json"]["redacted"] is True
