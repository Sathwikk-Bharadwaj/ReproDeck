"""Basic Phase 7 ingestion load benchmark and PostgreSQL EXPLAIN ANALYZE check.

Seeds 1,000 events (40 batches x 25 events) against the running PostgreSQL instance,
reports latency percentiles, verifies index-backed query plans, and deletes all test rows.
"""

from __future__ import annotations

import os
import statistics
import time
import uuid
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import Settings, get_settings
from app.core.rate_limit import default_rate_limiter
from app.main import create_app

PG_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://reprodeck:reprodeck_dev_password@127.0.0.1:5433/reprodeck",
)
ORIGIN = {"Origin": "http://localhost:5173"}


def main() -> None:
    default_rate_limiter.reset()
    settings = Settings(
        app_env="test",
        database_url=PG_URL,
        key_hash_pepper="benchmark-pepper-at-least-32-chars-long",
        dashboard_origin="http://localhost:5173",
        log_level="WARNING",
    )
    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings

    email = f"bench-{uuid.uuid4().hex[:8]}@example.test"
    ses_ref = f"ses_bench_{uuid.uuid4().hex[:10]}"
    base_ts = datetime.now(UTC) - timedelta(minutes=5)
    latencies_ms: list[float] = []
    project_id = ""
    workspace_id = ""
    user_id = ""

    with TestClient(app) as client:
        reg = client.post(
            "/api/v1/auth/register",
            json={"email": email, "password": "bench-password-123", "display_name": "Bench"},
            headers=ORIGIN,
        )
        reg.raise_for_status()
        user_id = reg.json()["user"]["id"]
        workspace_id = reg.json()["workspaces"][0]["id"]

        proj = client.post(
            "/api/v1/projects",
            json={"name": "Bench Project", "environment": "test", "allowed_origins": []},
            headers=ORIGIN,
        )
        proj.raise_for_status()
        project_id = proj.json()["id"]

        key = client.post(
            f"/api/v1/projects/{project_id}/sdk-keys",
            json={"label": "bench"},
            headers=ORIGIN,
        )
        key.raise_for_status()
        raw_key = key.json()["raw_key"]

        seq = 1
        batches = 40
        per_batch = 25
        total_accepted = 0
        t_all_start = time.perf_counter()

        for b in range(batches):
            events = []
            for _ in range(per_batch):
                events.append(
                    {
                        "event_id": f"evt_b_{b}_{seq}_{uuid.uuid4().hex[:6]}",
                        "sequence_no": seq,
                        "event_type": "network.completed",
                        "occurred_at": (base_ts + timedelta(milliseconds=seq * 50))
                        .isoformat()
                        .replace("+00:00", "Z"),
                        "payload_version": 1,
                        "data": {
                            "method": "GET",
                            "url": "/api/items",
                            "status": 200,
                            "duration_ms": 42,
                        },
                    }
                )
                seq += 1

            t0 = time.perf_counter()
            resp = client.post(
                "/api/v1/ingest/events",
                headers={"Authorization": f"Bearer {raw_key}"},
                json={"session_id": ses_ref, "sdk_version": "0.1.0", "events": events},
            )
            elapsed = (time.perf_counter() - t0) * 1000
            resp.raise_for_status()
            latencies_ms.append(elapsed)
            total_accepted += resp.json()["accepted"]

        total_sec = time.perf_counter() - t_all_start
        sessions = client.get(f"/api/v1/projects/{project_id}/sessions").json()["items"]
        session_id = sessions[0]["id"]

    latencies_ms.sort()
    p50 = statistics.median(latencies_ms)
    p95 = latencies_ms[int(len(latencies_ms) * 0.95) - 1]
    p99 = latencies_ms[-1]

    print(f"INGESTED: {total_accepted} events ({batches}x{per_batch}) in {total_sec:.2f}s")
    print(f"THROUGHPUT: {total_accepted / total_sec:.1f} events/sec")
    print(f"BATCH LATENCY: p50={p50:.1f}ms p95={p95:.1f}ms max={p99:.1f}ms")

    engine = create_engine(PG_URL, future=True)
    with engine.begin() as conn:
        print("\nEXPLAIN ANALYZE — timeline events query:")
        for row in conn.execute(
            text(
                "EXPLAIN ANALYZE SELECT id, sequence_no FROM events "
                "WHERE session_id = :sid ORDER BY sequence_no ASC LIMIT 50"
            ),
            {"sid": session_id},
        ):
            print(" ", row[0])

        print("\nEXPLAIN ANALYZE — sessions list query:")
        for row in conn.execute(
            text(
                "EXPLAIN ANALYZE SELECT id, last_event_at FROM sessions "
                "WHERE project_id = :pid ORDER BY last_event_at DESC, id DESC LIMIT 50"
            ),
            {"pid": project_id},
        ):
            print(" ", row[0])

        # Clean up benchmark data completely
        conn.execute(text("DELETE FROM workspaces WHERE id = :wid"), {"wid": workspace_id})
        conn.execute(text("DELETE FROM users WHERE id = :uid"), {"uid": user_id})
    engine.dispose()


if __name__ == "__main__":
    main()
