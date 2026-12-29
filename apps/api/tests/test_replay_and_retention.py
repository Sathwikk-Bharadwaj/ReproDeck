"""Integration tests for Phase 9 replay API, SSRF guards, batched ingest, and retention sweep."""

from __future__ import annotations

import base64
import importlib.util
import json
import os
import sys
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.rate_limit import default_rate_limiter
from app.main import create_app
from app.models.capsule import Capsule
from app.models.project import Project
from app.models.telemetry import BrowserSession, Event
from app.services.replay_url_guard import is_forbidden_ip

REPO_ROOT = Path(__file__).resolve().parents[3]
API_ROOT = Path(__file__).resolve().parents[1]
TEST_DB_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://reprodeck:reprodeck_dev_password@127.0.0.1:5433/reprodeck",
)
ORIGIN = {"Origin": "http://localhost:5173"}
TINY_PNG_B64 = base64.b64encode(
    bytes.fromhex(
        "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
        "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
    )
).decode("ascii")


def _load_purge_module() -> Any:
    spec = importlib.util.spec_from_file_location(
        "purge_expired_sessions", REPO_ROOT / "scripts" / "purge_expired_sessions.py"
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules["purge_expired_sessions"] = mod
    spec.loader.exec_module(mod)
    return mod


def _make_settings(tmp_path: Path) -> Settings:
    return Settings(
        app_env="test",
        database_url=TEST_DB_URL,
        key_hash_pepper="test-pepper-at-least-32-characters-long!",
        replay_worker_token="test-replay-token-at-least-32-chars-ok!",
        replay_artifacts_dir=str(tmp_path / "artifacts"),
        dashboard_origin="http://localhost:5173",
    )


def _seed_user_project_capsule(client: TestClient, email: str) -> tuple[str, str, str, str]:
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "strong-password-123", "display_name": "Tester"},
        headers=ORIGIN,
    )
    assert reg.status_code == 201
    proj = client.post(
        "/api/v1/projects",
        json={
            "name": "Replay Proj",
            "environment": "staging",
            "allowed_origins": ["http://127.0.0.1:5174"],
            "retention_days": 7,
        },
        headers=ORIGIN,
    )
    assert proj.status_code == 201
    project_id = proj.json()["id"]

    key_resp = client.post(
        f"/api/v1/projects/{project_id}/sdk-keys",
        json={"label": "k1"},
        headers=ORIGIN,
    )
    raw_key = key_resp.json()["raw_key"]

    batch = json.loads((REPO_ROOT / "tests/fixtures/valid-checkout-batch.json").read_text())[
        "batch"
    ]
    ing = client.post(
        "/api/v1/ingest/events",
        json=batch,
        headers={"Authorization": f"Bearer {raw_key}"},
    )
    assert ing.status_code == 200
    assert ing.json()["accepted"] == len(batch["events"])

    # Re-ingest same batch to verify batched multi-row INSERT idempotency.
    dup = client.post(
        "/api/v1/ingest/events",
        json=batch,
        headers={"Authorization": f"Bearer {raw_key}"},
    )
    assert dup.status_code == 200
    assert dup.json()["accepted"] == 0
    assert dup.json()["duplicates"] == len(batch["events"])

    # Inject a conflicting sequence_no with a fresh event_id.
    conflict_batch = json.loads(json.dumps(batch))
    conflict_batch["events"] = [
        dict(batch["events"][0], event_id=f"evt_conflict_{uuid.uuid4().hex}")
    ]
    c_res = client.post(
        "/api/v1/ingest/events",
        json=conflict_batch,
        headers={"Authorization": f"Bearer {raw_key}"},
    )
    assert c_res.status_code == 200
    assert c_res.json()["accepted"] == 0
    assert c_res.json()["rejected"] == 1
    assert c_res.json()["errors"][0]["reason"] == "duplicate_sequence_no"

    session_id = client.get(f"/api/v1/projects/{project_id}/sessions").json()["items"][0]["id"]
    cap = client.post(
        "/api/v1/capsules",
        json={
            "session_id": session_id,
            "title": 'Bug "quoted" */ $ {evil}',
            "severity": "high",
            "status": "open",
        },
        headers=ORIGIN,
    )
    assert cap.status_code == 201
    return project_id, session_id, cap.json()["id"], raw_key


def test_ssrf_python_ip_guard() -> None:
    import ipaddress

    for ip in (
        "169.254.169.254",
        "10.0.0.1",
        "172.16.5.4",
        "192.168.1.1",
        "100.64.0.1",
        "0.0.0.0",  # noqa: S104
        "fe80::1",
        "fd00:ec2::254",
        "::ffff:169.254.169.254",
    ):
        assert is_forbidden_ip(ipaddress.ip_address(ip), allow_loopback=True) is True
    assert is_forbidden_ip(ipaddress.ip_address("127.0.0.1"), allow_loopback=False) is True
    assert is_forbidden_ip(ipaddress.ip_address("127.0.0.1"), allow_loopback=True) is False


def test_phase9_replay_migration_api_idor_export_and_retention(tmp_path: Path) -> None:
    os.environ["ALEMBIC_DATABASE_URL"] = TEST_DB_URL
    cfg = Config(str(API_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_ROOT / "app/db/migrations"))
    command.upgrade(cfg, "head")
    command.downgrade(cfg, "0003_phase6_capsules")
    command.upgrade(cfg, "head")

    settings = _make_settings(tmp_path)
    default_rate_limiter.reset()
    app = create_app(settings)
    email_a = f"p9a-{uuid.uuid4().hex[:8]}@example.com"
    email_b = f"p9b-{uuid.uuid4().hex[:8]}@example.com"

    with TestClient(app) as client_a, TestClient(app) as client_b:
        project_id, session_id, capsule_id, _ = _seed_user_project_capsule(client_a, email_a)

        # Auto-derived draft plan.
        draft = client_a.get(f"/api/v1/capsules/{capsule_id}/replay-plan")
        assert draft.status_code == 200
        assert draft.json()["is_saved"] is False
        assert "not deterministic" in draft.json()["worker_notice"]

        # Reject SSRF targets on plan save.
        for bad_base, bad_hosts in [
            ("http://169.254.169.254", ["169.254.169.254"]),
            ("http://10.0.0.1", ["10.0.0.1"]),
            ("file:///etc/passwd", ["localhost"]),
            ("http://user:pass@127.0.0.1:5174", ["127.0.0.1"]),
            ("http://127.0.0.1:5174", ["example.com"]),
        ]:
            bad = client_a.put(
                f"/api/v1/capsules/{capsule_id}/replay-plan",
                json={
                    "base_url": bad_base,
                    "allowed_hosts": bad_hosts,
                    "steps": [{"action": "navigate", "target": "/checkout"}],
                },
                headers=ORIGIN,
            )
            assert bad.status_code == 422, f"expected 422 for {bad_base}"

        # Save valid plan.
        saved = client_a.put(
            f"/api/v1/capsules/{capsule_id}/replay-plan",
            json={
                "base_url": "http://127.0.0.1:5174",
                "allowed_hosts": ["127.0.0.1"],
                "steps": [
                    {"action": "navigate", "target": "/checkout"},
                    {"action": "click", "target": "#apply-coupon"},
                ],
                "expected_error_signature": "Coupon",
            },
            headers=ORIGIN,
        )
        assert saved.status_code == 200
        assert saved.json()["is_saved"] is True

        # Export starter .spec.ts — check escaping of quotes, comment-close, and $ {evil}.
        exp = client_a.get(f"/api/v1/capsules/{capsule_id}/export/playwright")
        assert exp.status_code == 200
        assert "attachment;" in exp.headers["content-disposition"]
        assert "not deterministic" in exp.text
        assert 'test("ReproDeck: Bug \\"quoted\\" */ $ {evil}"' in exp.text

        # Trigger run with mocked isolated worker response including PNG screenshot.
        fake_worker = {
            "run_id": "ignored",
            "status": "completed",
            "reproduced_expected_error": True,
            "observed_errors": [{"kind": "pageerror", "message": "Coupon boom"}],
            "divergence_summary": None,
            "steps": [
                {
                    "step_no": 1,
                    "action": "navigate",
                    "target": "/checkout",
                    "status": "passed",
                    "duration_ms": 42,
                    "error_message": None,
                },
                {
                    "step_no": 2,
                    "action": "click",
                    "target": "#apply-coupon",
                    "status": "passed",
                    "duration_ms": 25,
                    "error_message": None,
                },
            ],
            "screenshot_b64": TINY_PNG_B64,
        }
        with patch("app.services.replay_service._call_worker", return_value=fake_worker):
            run_resp = client_a.post(
                f"/api/v1/capsules/{capsule_id}/replay-runs",
                json={"timeout_ms": 15000},
                headers=ORIGIN,
            )
        assert run_resp.status_code == 201
        run_id = run_resp.json()["id"]
        assert run_resp.json()["status"] == "completed"
        assert run_resp.json()["has_screenshot"] is True
        assert len(run_resp.json()["steps"]) == 2

        shot = client_a.get(f"/api/v1/replay-runs/{run_id}/screenshot")
        assert shot.status_code == 200
        assert shot.headers["content-type"] == "image/png"
        assert shot.content.startswith(b"\x89PNG\r\n\x1a\n")

        # Worker unreachable records honest failed run (never fakes success).
        with patch(
            "app.services.replay_service._call_worker", side_effect=OSError("Connection refused")
        ):
            fail_resp = client_a.post(
                f"/api/v1/capsules/{capsule_id}/replay-runs",
                json={},
                headers=ORIGIN,
            )
        assert fail_resp.status_code == 201
        assert fail_resp.json()["status"] == "failed"
        assert "unavailable" in fail_resp.json()["divergence_summary"]

        # Cross-workspace IDOR must return 404 everywhere.
        client_b.post(
            "/api/v1/auth/register",
            json={"email": email_b, "password": "strong-password-123", "display_name": "Other"},
            headers=ORIGIN,
        )
        assert client_b.get(f"/api/v1/capsules/{capsule_id}/replay-plan").status_code == 404
        assert client_b.get(f"/api/v1/replay-runs/{run_id}").status_code == 404
        assert client_b.get(f"/api/v1/replay-runs/{run_id}/screenshot").status_code == 404
        assert client_b.get(f"/api/v1/capsules/{capsule_id}/export/playwright").status_code == 404

    # Retention sweep test: age session past 7 days, dry-run keeps it, apply purges & keeps capsule.
    engine = create_engine(TEST_DB_URL, future=True)
    purge_mod = _load_purge_module()
    try:
        with Session(engine) as db:
            sess = db.execute(
                select(BrowserSession).where(BrowserSession.id == uuid.UUID(session_id))
            ).scalar_one()
            sess.last_event_at = datetime.now(UTC) - timedelta(days=10)
            db.commit()

            dry = purge_mod.run_retention_sweep(
                db, now=datetime.now(UTC), apply=False, project_id=uuid.UUID(project_id)
            )
            assert dry["sessions_matched"] == 1
            assert dry["sessions_purged"] == 0

            applied = purge_mod.run_retention_sweep(
                db, now=datetime.now(UTC), apply=True, project_id=uuid.UUID(project_id)
            )
            assert applied["sessions_purged"] == 1
            assert applied["capsules_preserved"] == 1

            cap_after = db.execute(
                select(Capsule).where(Capsule.id == uuid.UUID(capsule_id))
            ).scalar_one()
            assert cap_after.session_id is None
            assert cap_after.session_deleted_at is not None
            remaining_events = db.execute(
                select(Event).where(Event.session_id == uuid.UUID(session_id))
            ).all()
            assert remaining_events == []

            # Clean up test project & users.
            proj_obj = db.get(Project, uuid.UUID(project_id))
            if proj_obj is not None:
                from app.models.workspace import Workspace

                ws = db.get(Workspace, proj_obj.workspace_id)
                if ws is not None:
                    db.delete(ws)
            from app.models.user import User

            for em in (email_a, email_b):
                u = db.execute(select(User).where(User.email == em)).scalar_one_or_none()
                if u is not None:
                    db.delete(u)
            db.commit()
    finally:
        engine.dispose()


@pytest.mark.parametrize("bad_env", ["production", "staging"])
def test_default_replay_token_rejected_in_prod(bad_env: str) -> None:
    with pytest.raises(ValueError, match="REPLAY_WORKER_TOKEN"):
        Settings(
            app_env=bad_env,  # type: ignore[arg-type]
            key_hash_pepper="valid-prod-pepper-at-least-32-chars-long!",
            session_cookie_secure=True,
        )
