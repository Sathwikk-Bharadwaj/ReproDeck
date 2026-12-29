# Phase 7 Security & Privacy Audit (Book §19.6)

- **Date:** 2026-12-29
- **Branch:** `feat/phase-7-quality`
- **Status:** Verified for MVP + V1 scope (Phase 9 replay SSRF check pending Phase 9)

## 1. Pre-Release Privacy Checklist

| Question (Book §19.6) | Result | Concrete Evidence |
|---|---|---|
| Can any default-configured event collect a password, payment field, cookie, storage value, header, or body? | **PASS** | SDK defaults `maskAllInputs: true`, `captureText: false`, `clicks: false`, `stripQueryParams: true`, `stripFragments: true`, blocks `input[type='password']`, `[data-private]`, `.sensitive`. Backend enforces `extra="forbid"` on every Event Schema v1 model and redacts URLs/messages/stacks. Verified by `sdk.test.ts`, `test_redaction_and_cors.py`, and E2E `acceptance.spec.ts`. |
| Can an attacker use an SDK write key to read or alter dashboard data? | **PASS** | `app/api/deps.py:get_current_user` reads only the opaque `HttpOnly` cookie and ignores `Authorization: Bearer`. Verified in `test_backend_core_integration.py` (`401`). |
| Can one workspace/project query, collide with, or modify another project's data? | **PASS** | Every read/write query joins `workspace_members` and returns `404` on foreign resources. Client `session_id` and `event_id` use project-scoped `UNIQUE (project_id, ...)` constraints (ADR-0003). Verified in `test_backend_core_integration.py`, `test_ingestion_integration.py`, `test_overview_integration.py`, `test_capsules_integration.py`, and E2E. |
| Can arbitrary event data or capsule notes render as executable HTML or `javascript:` links? | **PASS** | ESLint rule bans `dangerouslySetInnerHTML`. All event metadata and notes render strictly via React text nodes. Verified with `tests/fixtures/sensitive-redaction-cases.json` in `EventTimeline.test.tsx`. |
| Can Phase 9 replay reach internal network services or cloud metadata endpoints? | **Pending Phase 9** | Isolated replay worker is intentionally not implemented until Phase 9. |
| Are deletion and retention behaviors accurately implemented and documented? | **PASS** | Synchronous `DELETE /sessions/{id}` cascades raw events while preserving linked capsules (`ON DELETE SET NULL`, `session_deleted_at`, snapshot & notes intact, `Partial` banner). Verified in `test_capsules_integration.py` and `Capsules.test.tsx`. |
| Are application logs free of secrets, tokens, passwords, and raw sensitive payloads? | **PASS** | `app/core/logging.py:redact_mapping` recursively redacts `authorization`, `cookie`, `password`, `raw_key`, `token`, `secret`, etc. Raw event bodies are never logged. Verified in `test_errors_and_logging.py`. |

## 2. Measured Ingestion Benchmark & Query Plans (PostgreSQL 16)

Executed via `scripts/benchmark_ingest.py` (`40` batches × `25` events = `1,000` events, single-threaded, full auth + validation + redaction + idempotency + gap detection + commit):

- **Total time:** `3.45s` (`289.9 events/sec`)
- **Batch latency:** `p50 = 83.2ms`, `p95 = 102.2ms`, `max = 118.9ms`
- **Timeline query (`events` by `session_id ORDER BY sequence_no LIMIT 50`):** `0.473 ms` (`Bitmap Index Scan` on `ix_events_session_type_seq`)
- **Sessions list query (`sessions` by `project_id ORDER BY last_event_at DESC, id DESC LIMIT 50`):** `0.257 ms` (`Index Only Scan` on `ix_sessions_project_last_event`)

*Optimization path if throughput needs grow:* replace per-event `INSERT` loop with a single batched multi-row `INSERT ... ON CONFLICT DO NOTHING`, and compute sequence gaps asynchronously or on read rather than inside every ingest transaction.
