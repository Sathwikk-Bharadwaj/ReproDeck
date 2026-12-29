"""Live PostgreSQL integration tests for Bug Capsules, V1 search/filters, and share links."""

import os
import uuid
from collections.abc import Generator
from datetime import UTC, datetime, timedelta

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


pytestmark = pytest.mark.skipif(not _pg_up(PG_URL), reason="Live PostgreSQL unavailable.")


@pytest.fixture(scope="module")
def migrated() -> Generator[str, None, None]:
    cfg = Config("alembic.ini")
    os.environ["ALEMBIC_DATABASE_URL"] = PG_URL
    command.upgrade(cfg, "head")
    command.downgrade(cfg, "0002_phase3_ingestion")
    command.upgrade(cfg, "head")
    yield PG_URL


@pytest.fixture
def client(migrated: str) -> Generator[TestClient, None, None]:
    default_rate_limiter.reset()
    settings = Settings(
        app_env="test",
        database_url=migrated,
        key_hash_pepper="capsule-test-pepper-at-least-32-chars",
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


def test_capsule_lifecycle_search_share_idor_and_deleted_session(client: TestClient) -> None:
    email_a = f"cap-a-{uuid.uuid4().hex[:8]}@example.test"
    email_b = f"cap-b-{uuid.uuid4().hex[:8]}@example.test"
    assert (
        client.post(
            "/api/v1/auth/register",
            json={"email": email_a, "password": "secure-password-123", "display_name": "Alice"},
            headers=ORIGIN,
        ).status_code
        == 201
    )

    proj = client.post(
        "/api/v1/projects",
        json={"name": "Store", "environment": "staging", "allowed_origins": []},
        headers=ORIGIN,
    ).json()
    raw_key = client.post(
        f"/api/v1/projects/{proj['id']}/sdk-keys", json={"label": "k"}, headers=ORIGIN
    ).json()["raw_key"]

    now = datetime.now(UTC)
    t1 = (now - timedelta(seconds=10)).isoformat().replace("+00:00", "Z")
    t2 = now.isoformat().replace("+00:00", "Z")
    ses_ref = f"ses_cap_{uuid.uuid4().hex[:12]}"

    r_ing = client.post(
        "/api/v1/ingest/events",
        headers={"Authorization": f"Bearer {raw_key}"},
        json={
            "session_id": ses_ref,
            "sdk_version": "0.1.0",
            "events": [
                {
                    "event_id": f"evt_c1_{uuid.uuid4().hex[:10]}",
                    "sequence_no": 1,
                    "event_type": "page.view",
                    "occurred_at": t1,
                    "payload_version": 1,
                    "data": {"route": "/checkout"},
                },
                {
                    "event_id": f"evt_c2_{uuid.uuid4().hex[:10]}",
                    "sequence_no": 2,
                    "event_type": "network.completed",
                    "occurred_at": t2,
                    "payload_version": 1,
                    "data": {
                        "method": "POST",
                        "url": "/api/cart/coupon",
                        "status": 500,
                        "duration_ms": 812,
                    },
                },
            ],
        },
    )
    assert r_ing.status_code == 200
    session_id = client.get(f"/api/v1/projects/{proj['id']}/sessions").json()["items"][0]["id"]

    # Invalid window (time_end < time_start) rejected with 422
    bad_win = client.post(
        "/api/v1/capsules",
        json={"session_id": session_id, "title": "Bad", "time_start": t2, "time_end": t1},
        headers=ORIGIN,
    )
    assert bad_win.status_code == 422

    # Valid capsule creation (draft status)
    cap_resp = client.post(
        "/api/v1/capsules",
        json={
            "session_id": session_id,
            "title": "Cart total wrong after SAVE50 coupon",
            "severity": "high",
            "status": "draft",
            "tags": ["checkout", "coupon", "CHECKOUT"],
            "ticket_ref": "BUG-402",
        },
        headers=ORIGIN,
    )
    assert cap_resp.status_code == 201
    cap = cap_resp.json()
    cap_id = cap["id"]
    assert cap["tags"] == ["checkout", "coupon"]
    assert cap["session_unavailable"] is False

    # Overview reflects real open capsule count
    ov = client.get("/api/v1/overview").json()
    assert ov["open_capsules_count"] == 1
    assert ov["recent_capsules"][0]["id"] == cap_id

    # Invalid direct jump draft -> resolved rejected with 422
    assert (
        client.patch(
            f"/api/v1/capsules/{cap_id}", json={"status": "resolved"}, headers=ORIGIN
        ).status_code
        == 422
    )
    # Valid transitions: draft -> open -> investigating -> resolved
    for nxt in ("open", "investigating", "resolved"):
        up = client.patch(f"/api/v1/capsules/{cap_id}", json={"status": nxt}, headers=ORIGIN)
        assert up.status_code == 200
        assert up.json()["status"] == nxt
    assert up.json()["resolved_at"] is not None

    # Investigation note tagged as hypothesis
    note = client.post(
        f"/api/v1/capsules/{cap_id}/notes",
        json={"note_type": "hypothesis", "body": "Coupon endpoint may throw on empty cart."},
        headers=ORIGIN,
    )
    assert note.status_code == 201
    assert note.json()["note_type"] == "hypothesis"

    # V1 search & SQL-injection safety
    found = client.get("/api/v1/capsules?q=SAVE50&severity=high&status=resolved").json()["items"]
    assert len(found) == 1 and found[0]["id"] == cap_id
    sqli = client.get("/api/v1/capsules?q=%27+OR+1%3D1+--").json()["items"]
    assert sqli == []

    # V1 authenticated share link (no public anonymous access!)
    share = client.post(
        f"/api/v1/capsules/{cap_id}/share-links", json={"expires_in_hours": 24}, headers=ORIGIN
    )
    assert share.status_code == 201
    token = share.json()["token"]
    link_id = share.json()["link"]["id"]
    assert client.get(f"/api/v1/shared/capsules/{token}").status_code == 200

    # List share links must never expose raw token or token_hash
    links_list = client.get(f"/api/v1/capsules/{cap_id}/share-links").text
    assert token not in links_list and "token_hash" not in links_list

    # Logout -> share link returns 401 (never anonymous!)
    client.post("/api/v1/auth/logout", headers=ORIGIN)
    assert client.get(f"/api/v1/shared/capsules/{token}").status_code == 401

    # Bob (foreign workspace) gets 404 on capsule AND share link
    client.post(
        "/api/v1/auth/register",
        json={"email": email_b, "password": "secure-password-456", "display_name": "Bob"},
        headers=ORIGIN,
    )
    assert client.get(f"/api/v1/capsules/{cap_id}").status_code == 404
    assert client.get(f"/api/v1/shared/capsules/{token}").status_code == 404

    # Log Alice back in: revoke share link -> 404
    client.post("/api/v1/auth/logout", headers=ORIGIN)
    client.post(
        "/api/v1/auth/login",
        json={"email": email_a, "password": "secure-password-123"},
        headers=ORIGIN,
    )
    assert (
        client.delete(
            f"/api/v1/capsules/{cap_id}/share-links/{link_id}", headers=ORIGIN
        ).status_code
        == 204
    )
    assert client.get(f"/api/v1/shared/capsules/{token}").status_code == 404

    # Deleting source session preserves capsule honestly with snapshot & notes intact (ADR-0008)
    assert client.delete(f"/api/v1/sessions/{session_id}", headers=ORIGIN).status_code == 204
    after = client.get(f"/api/v1/capsules/{cap_id}").json()
    assert after["session_id"] is None
    assert after["session_deleted_at"] is not None
    assert after["session_unavailable"] is True
    assert after["completeness_status"] == "partial"
    assert after["original_session_ref"] == ses_ref
    assert len(after["notes"]) == 1

    evts_after = client.get(f"/api/v1/capsules/{cap_id}/events").json()
    assert evts_after["session_unavailable"] is True
    assert evts_after["items"] == []
