"""Deterministic local demo seeder and reset script (Book §27.3).

Creates a repeatable showcase account, workspace, project, SDK write key, checkout bug session
(loaded from tests/fixtures/valid-checkout-batch.json), Bug Capsule, and notes.
Refuses to run when APP_ENV=production.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

REPO_ROOT = Path(__file__).resolve().parents[1]
FIXTURE_PATH = REPO_ROOT / "tests" / "fixtures" / "valid-checkout-batch.json"
DEMO_EMAIL = os.environ.get("DEMO_EMAIL", "demo@reprodeck.local")
DEMO_PASSWORD = os.environ.get("DEMO_PASSWORD", "reprodeck-demo-local-only")


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed or reset deterministic ReproDeck demo data.")
    parser.add_argument("--reset", action="store_true", help="Delete existing demo account first.")
    args = parser.parse_args()

    app_env = os.environ.get("APP_ENV", "development").lower()
    if app_env == "production":
        print("Refusing to seed demo data when APP_ENV=production.", file=sys.stderr)
        sys.exit(1)

    # Ensure API package resolves from scripts/ invocation.
    sys.path.insert(0, str(REPO_ROOT / "apps" / "api"))
    from app.core.config import get_settings
    from app.core.rate_limit import default_rate_limiter
    from app.main import create_app

    settings = get_settings()
    dashboard_origin = {"Origin": settings.dashboard_origin}
    engine = create_engine(settings.database_url, future=True)

    if args.reset:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "DELETE FROM workspaces WHERE owner_user_id IN "
                    "(SELECT id FROM users WHERE email = :email)"
                ),
                {"email": DEMO_EMAIL},
            )
            conn.execute(text("DELETE FROM users WHERE email = :email"), {"email": DEMO_EMAIL})
        print(f"Reset completed for {DEMO_EMAIL}.")

    default_rate_limiter.reset()
    app = create_app(settings)
    with TestClient(app) as client:
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "email": DEMO_EMAIL,
                "password": DEMO_PASSWORD,
                "display_name": "Demo Engineer",
                "workspace_name": "ReproDeck Demo",
            },
            headers=dashboard_origin,
        )
        if reg.status_code == 409:
            print(f"Demo user {DEMO_EMAIL} already exists. Pass --reset to recreate cleanly.")
            return
        reg.raise_for_status()

        proj = client.post(
            "/api/v1/projects",
            json={
                "name": "Checkout Demo (Staging)",
                "environment": "staging",
                "allowed_origins": ["http://127.0.0.1:5174", "http://localhost:5174"],
                "retention_days": 30,
            },
            headers=dashboard_origin,
        )
        proj.raise_for_status()
        project_id = proj.json()["id"]

        key_resp = client.post(
            f"/api/v1/projects/{project_id}/sdk-keys",
            json={"label": "Sample App Demo Key"},
            headers=dashboard_origin,
        )
        key_resp.raise_for_status()
        raw_key = key_resp.json()["raw_key"]

        fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
        batch = fixture["batch"]
        ing = client.post(
            "/api/v1/ingest/events",
            json=batch,
            headers={"Authorization": f"Bearer {raw_key}"},
        )
        ing.raise_for_status()

        session_id = client.get(f"/api/v1/projects/{project_id}/sessions").json()["items"][0]["id"]
        cap = client.post(
            "/api/v1/capsules",
            json={
                "session_id": session_id,
                "title": "Cart total incorrect after coupon SAVE50",
                "summary": "Applying SAVE50 triggers HTTP 500 followed by a client TypeError.",
                "severity": "high",
                "status": "open",
                "tags": ["checkout", "coupon"],
                "ticket_ref": "DEMO-101",
            },
            headers=dashboard_origin,
        )
        cap.raise_for_status()
        cap_id = cap.json()["id"]
        client.patch(
            f"/api/v1/capsules/{cap_id}",
            json={"status": "investigating"},
            headers=dashboard_origin,
        ).raise_for_status()

        client.post(
            f"/api/v1/capsules/{cap_id}/notes",
            json={
                "note_type": "observation",
                "body": "POST /api/cart/coupon returned HTTP 500 (request_id: req_cpn_500).",
            },
            headers=dashboard_origin,
        ).raise_for_status()
        client.post(
            f"/api/v1/capsules/{cap_id}/notes",
            json={
                "note_type": "hypothesis",
                "body": "Client may assume errData.discount exists even on 500 error responses.",
            },
            headers=dashboard_origin,
        ).raise_for_status()

        print("Demo seed complete!")
        print(f"  Dashboard login : {DEMO_EMAIL} / (DEMO_PASSWORD env var)")
        print(f"  Project ID      : {project_id}")
        print(f"  Capsule ID      : {cap_id}")
        print(f"  SDK Write Key   : {raw_key}  (shown once; paste into sample-app)")

    engine.dispose()


if __name__ == "__main__":
    main()
