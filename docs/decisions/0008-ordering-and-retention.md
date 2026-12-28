# ADR-0008: Deterministic Event Ordering & Capsule Preservation on Deletion

- **Date:** 2026-12-28
- **Status:** Accepted

## Context
Two subtle correctness issues appear in the project book:
1. **Ordering:** §13.3 enforces `UNIQUE (session_id, sequence_no)`, while §17.1 sorts by `occurred_at` then `sequence_no`. If a page reload resets `sequence_no` to `1` while reusing `session_id`, inserts collide. If a client clock skews backward, sorting by `occurred_at` first breaks causal order.
2. **Deletion:** §13.3 warns against unexpected cascade deletes, while §19.4/§22 require retention cleanup and showing an "unavailable" state when a capsule's session is deleted.

## Decision
1. **Per-tab session + persisted counter:** The SDK stores `session_id` and its monotonic `next_sequence_no` **together in `sessionStorage`** (per browser tab), so reloads continue monotonically without colliding and separate tabs get separate sessions.
2. **Honest ordering & timestamps:** Store `occurred_at` (client UTC, nullable), `server_received_at`, and `timestamp_estimated` (true when missing or grossly skewed). Default timeline sorting inside a single session is **`sequence_no ASC`** (causal order within the tab), with an option to view/sort by `occurred_at ASC, sequence_no ASC`. Missing integers between `1..max(sequence_no)` are computed and shown explicitly as **sequence gap warnings**.
3. **Capsule survival on deletion:** `capsules.session_id` is nullable with **`ON DELETE SET NULL`**. Deleting or expiring a session removes its raw events while stamping `session_deleted_at` and retaining `original_session_ref` + `session_snapshot_json` on linked capsules, which honestly display `Session unavailable (deleted)` and `Partial` completeness.

## Alternatives Considered
- **Sort strictly by `occurred_at` first**: Rejected — NTP/manual clock skew silently inverts click → API → error causality.
- **`ON DELETE CASCADE` on `capsules.session_id`**: Rejected — destroys developer investigation notes and audit trail.
- **`ON DELETE RESTRICT` on `capsules.session_id`**: Rejected — blocks privacy-mandated retention purging of raw events.

## Consequences
- Causal timeline accuracy survives clock skew and page reloads; gaps are never silently hidden.
- Retention deletion satisfies privacy governance without breaking capsule audit history.
