# Known Limitations & Honest Constraints

This document tracks real technical limitations of the current ReproDeck implementation so users, reviewers, and interviewers have an accurate picture.

## Product & Browser Capture Limitations
- **Not deterministic runtime replay:** ReproDeck reconstructs an ordered event timeline and attempts a controlled Playwright reproduction against an allowlisted test environment (`apps/replay-worker`). It cannot recreate server state, feature flags, random values, third-party scripts, or exact original browser memory.
- **No DOM mutation / video recording:** Visual pixel playback is intentionally out of scope; privacy-first structured metadata is prioritized instead.
- **Unload flush limit (`keepalive`):** Because `navigator.sendBeacon()` cannot attach `Authorization: Bearer` headers (ADR-0006), SDK lifecycle flushes use `fetch(..., { keepalive: true })`, which browsers cap at **64 KiB** (SDK chunks at 60 KiB). If a tab crashes or loses power abruptly, queued events can still be lost.
- **Per-tab sessions:** Session IDs and sequence counters live in `sessionStorage` per browser tab (ADR-0008). Cross-tab flows appear as separate sessions.
- **Saved filter presets:** Optional V1 sub-item from project book §7.5 is deferred; ad-hoc cross-field search and filtering are implemented.

## Backend, Scalability & Operational Limitations
- **Single-process in-memory rate limiter:** Counters in `app/core/rate_limit.py` are not shared across multiple API workers or replicas. Swap the `RateLimiter` protocol to Redis before running multi-instance production deployments.
- **Scheduled cron trigger external to API:** `scripts/purge_expired_sessions.py` implements automated retention purging (`--dry-run` default / `--apply`) while preserving linked Bug Capsules, and expired auth token cleanup, but scheduling it (cron / Task Scheduler / Kubernetes CronJob) is left to the deployment environment.
- **Upstream deprecation notices (non-blocking):** `pnpm` flags `eslint@9.39.5` and `whatwg-encoding@3.1.1` (transitive via `jsdom`); Starlette `1.11.2` warns favoring `httpx2` over `httpx` in `TestClient`.
- **Controlled Replay requires separate worker process/container:** `apps/replay-worker` runs isolated from FastAPI (`REPLAY_WORKER_URL`, `REPLAY_WORKER_TOKEN`); if the worker is offline, replay runs honestly record `failed` with an actionable error instead of faking results.
