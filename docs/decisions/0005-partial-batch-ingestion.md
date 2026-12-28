# ADR-0005: Partial Batch Ingestion & Idempotency Semantics

- **Date:** 2026-12-28
- **Status:** Accepted

## Context
Project book §14.5 defines an `INVALID_EVENT_BATCH` error envelope, while §22 requires isolating malformed events without corrupting valid events in the same batch. In FastAPI, typing `events: list[EventIn]` causes Pydantic to reject the entire HTTP request with `422` if even one item is invalid.

## Decision
1. Validate the outer batch envelope first (`session_id`, `sdk_version`, `environment`, `dropped_events_count`, raw byte cap ≤ 256 KiB, event count 1..50), keeping `events: list[dict[str, Any]]`.
2. Validate and defense-in-depth sanitize **each event individually** against Event Schema v1.
3. Persist valid events transactionally using PostgreSQL `INSERT ... ON CONFLICT (project_id, client_event_id) DO NOTHING`, distinguishing `accepted`, `duplicates`, and `rejected` counts explicitly.
4. Return `200 OK` if at least one event was accepted or deduplicated (including per-event safe error details in `errors`), `422` if the envelope is invalid or **all** events failed validation, and `503` if PostgreSQL fails (acknowledging nothing so the SDK retries).

## Alternatives Considered
- **All-or-nothing batch rejection**: Rejected — one buggy event would drop 49 valuable debugging events from the same incident.
- **HTTP `207 Multi-Status`**: Rejected — less idiomatic for browser SDK `fetch` handling; `200 OK` with explicit `accepted`/`duplicates`/`rejected` counts is clearer and easier to monitor.

## Consequences
- Resilient ingestion that preserves evidence during SDK bugs or partial schema mismatches.
- Accurate observability (duplicate retries are not miscounted as new events or failures).
