# Known Limitations & Honest Constraints

This document tracks real technical limitations of the current ReproDeck implementation so users, reviewers, and interviewers have an accurate picture.

## Product & Browser Capture Limitations
- **Not deterministic runtime replay:** ReproDeck reconstructs an ordered event timeline and (in Phase 9) attempts a controlled Playwright reproduction against a known test environment. It cannot recreate server state, feature flags, random values, third-party scripts, or exact original browser memory.
- **No DOM mutation / video recording:** Visual pixel playback is intentionally out of scope; privacy-first structured metadata is prioritized instead.
- **Unload flush limit (`keepalive`):** Because `navigator.sendBeacon()` cannot attach `Authorization: Bearer` headers (ADR-0006), SDK lifecycle flushes use `fetch(..., { keepalive: true })`, which browsers cap at **64 KiB** (SDK chunks at 60 KiB). If a tab crashes or loses power abruptly, queued events can still be lost.
- **Per-tab sessions:** Session IDs and sequence counters live in `sessionStorage` per browser tab (ADR-0008). Cross-tab flows appear as separate sessions.
- **Saved filter presets:** Optional V1 sub-item from project book §7.5 is deferred; ad-hoc cross-field search and filtering are implemented.

## Backend, Scalability & Operational Limitations
- **Single-process in-memory rate limiter:** Counters in `app/core/rate_limit.py` are not shared across multiple API workers or replicas. Swap the `RateLimiter` protocol to Redis before running multi-instance production deployments.
- **Per-event insert loop during ingestion:** `telemetry_repo.insert_events_idempotently` inserts rows one-by-one inside a transaction (~`290 events/sec` locally). Sufficient for dev/small-team workloads; batching into a single multi-row `INSERT` and moving gap detection out of the write path is the first optimization step at higher volume.
- **No background job queue or object storage yet:** Retention purging runs manually via explicit `DELETE /sessions/{id}` and `DELETE /capsules/{id}` endpoints; scheduled automatic retention sweeps are not yet built.
- **Upstream deprecation notices (non-blocking):** `pnpm` flags `eslint@9.39.5` and `whatwg-encoding@3.1.1` (transitive via `jsdom`); Starlette `1.11.2` warns favoring `httpx2` over `httpx` in `TestClient`.
- **Advanced Replay (Phase 9):** Isolated Playwright replay worker and `.spec.ts` export are planned next and are **not** yet implemented.
