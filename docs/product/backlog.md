# ReproDeck — Phased Implementation Backlog

Issues are ordered by phase and milestone dependency. Do not begin a phase until the preceding milestone gate passes.

## Phase 0 — Discovery *(current)*
- [x] `RD-001` Audit project book for contradictions, security gaps, and missing contracts.
- [x] `RD-002` Initialize Git repo, `.gitignore`, `README.md`, `CONTRIBUTING.md`.
- [x] `RD-003` Write PRD (`docs/product/prd.md`), wireframes (`docs/product/wireframes.md`), backlog.
- [x] `RD-004` Write system architecture, data model diagram, API contract.
- [x] `RD-005` Author canonical `event-v1.schema.json` and shared fixtures (`tests/fixtures/`).
- [x] `RD-006` Author threat model and ADR-0001..0008.
- [x] `RD-007` Validate JSON schema/fixtures and commit Phase 0 on `docs/phase-0-discovery`.

## Phase 1 — Foundations *(Gate: both apps run, DB connects, CI green)*
- [x] `RD-101` Configure `pnpm-workspace.yaml` and Python `apps/api/pyproject.toml` (`ruff`, `mypy`, `pytest`).
- [x] `RD-102` Add `docker-compose.yml` with PostgreSQL (named volume, healthcheck) and `.env.example`.
- [x] `RD-103` Scaffold FastAPI shell (`core/config.py`, `core/logging.py`, `core/errors.py`, `/api/v1/health/live`, `/ready`).
- [x] `RD-104` Scaffold React + TypeScript + Vite + Tailwind dark shell (`apps/dashboard`) with Vitest setup.
- [x] `RD-105` Scaffold `@reprodeck/browser` package (`packages/browser-sdk`) with build + Vitest setup.
- [x] `RD-106` Add baseline `.github/workflows/ci.yml` (lint, typecheck, test, build).

## Phase 2 — Backend Core *(Gate: project CRUD + auth/IDOR tests pass on Postgres)*
- [x] `RD-201` Set up SQLAlchemy 2.x models & Alembic initial migration (`users`, `user_sessions`, `workspaces`, `workspace_members`, `projects`, `sdk_keys`, `audit_logs`).
- [x] `RD-202` Implement `Argon2id` password hashing, `HMAC-SHA256` SDK key hashing, opaque cookie session auth (`register`, `login`, `logout`, `me`), CSRF/Origin check, rate limiter protocol.
- [x] `RD-203` Implement Workspace & Project CRUD (create, list, get, rename, update config, archive) with strict membership authorization.
- [x] `RD-204` Implement SDK key issue (show once), list (prefix only), rotate, and revoke + audit log entries.
- [x] `RD-205` Write & execute unit + live PostgreSQL integration tests (normal, invalid, auth, rate limit, CSRF, write-key isolation, cross-workspace IDOR `404`, audit logs, reversible migration).

## Phase 3 — Ingestion *(Gate: script/tests ingest batches & query ordered events)*
- [x] `RD-301` Add Alembic migration for `sessions`, `ingestion_batches`, `events`.
- [x] `RD-302` Implement Pydantic v2 event schema v1 validators & defense-in-depth sanitizer/redactor (URL stripping, forbidden key rejection, secret pattern redaction, stack truncation).
- [x] `RD-303` Implement `POST /api/v1/ingest/events` with dedicated ingest CORS policy, write-key auth, byte/count caps, per-event partial-batch isolation, idempotency, transactional session upsert, and sequence gap tracking.
- [x] `RD-304` Implement `GET /api/v1/projects/{id}/sessions`, `GET /api/v1/sessions/{id}`, `GET /api/v1/sessions/{id}/events` (cursor pagination + deterministic ordering), `DELETE /api/v1/sessions/{id}`.
- [x] `RD-305` Add `pytest` suite against shared `tests/fixtures/` (duplicates, partial failures, malformed events, oversized batches, revoked keys, clock skew, sequence gaps, pagination).

## Phase 4 — Browser SDK & Sample App *(Gate: sample app sends safe events non-blocking)*
- [x] `RD-401` Build session manager (`sessionStorage` session ID + persisted monotonic `sequence_no`, inactivity/max-duration rollover, `identifySession()`).
- [x] `RD-402` Build privacy/masking module & normalizer (input/selector blocking, query/fragment stripping, header/body prohibition, text opt-in, length caps).
- [x] `RD-403` Build collectors (`page.view`, `route.change`, opt-in `interaction.click`, `console.error`, `window.error`, `promise.rejection`, `network.completed` with self-exclusion & `try/catch` isolation).
- [x] `RD-404` Build bounded batch queue, retry with exponential backoff + jitter (transient only), `fetch(..., { keepalive: true })`, drop tracking, `flush()`, `shutdown()`, debug mode.
- [x] `RD-405` Write Vitest suite covering collectors, masking, URL stripping, queue overflow, retry/backoff, offline, host-app safety, and self-recursion prevention.
- [x] `RD-406` Build `apps/sample-app` with deterministic checkout/coupon bug (`POST /api/cart/coupon -> 500` + `TypeError`), password field, and `?token=secret` URL decoy + reset button.

## Phase 5 — Developer Dashboard *(Gate: end-to-end sample bug visible in timeline)*
- [x] `RD-501` Build dark design system primitives (buttons, inputs, modals, cards, tables, badges, toast/notifications, skeletons, empty/error/partial states).
- [x] `RD-502` Build typed API client, auth provider/route guard, error boundary, and Auth screens.
- [x] `RD-503` Build Overview dashboard wired to real `GET /api/v1/overview`.
- [x] `RD-504` Build Projects list/detail screens (SDK setup snippet, key issue/rotate/revoke modals, origins/retention config).
- [x] `RD-505` Build Sessions list & chronological vertical Timeline (event filters, jump-to-error, gap/estimated/completeness banners, progressive detail drawer, strict plain-text XSS safety).
- [x] `RD-506` Write Vitest + RTL tests for states, sorting/filtering, malformed/unknown event rendering, XSS safety, and keyboard navigation.

## Phase 6 — Bug Capsules & V1 Increment *(Gate: full investigation + V1 search/share)*
- [x] `RD-601` Add Alembic migration for `capsules`, `capsule_notes`, and retention fields (`ON DELETE SET NULL` preserving audit semantics).
- [x] `RD-602` Implement Capsule CRUD, window validation, status transition rules (`draft`/`open`/`investigating`/`resolved`/`wont_fix`), notes, completeness computation, and deleted-session handling.
- [x] `RD-603` Build Capsules list & 3-pane Capsule Detail screen (responsive collapse below `1280px`).
- [x] `RD-604` **V1 (`§7.5`):** Cross-field search & filtering (project, env, severity, status, title/summary/ticket/session-ref search).
- [x] `RD-605` **V1 (`FR-09`):** Add `capsule_share_links` migration + mint/revoke/open authenticated share link (no public anonymous access).
- [x] `RD-606` Write backend & frontend tests for lifecycle transitions, window errors, deleted-session honesty, share-link auth, and search/filtering.

## Phase 7 — Quality, Security & Performance *(Gate: §20.5 E2E + §19.6 checklist)*
- [x] `RD-701` Write & pass Playwright E2E acceptance test (`tests/e2e/`) executing book §20.5 steps 1–9 live across Postgres + API + Sample App + Dashboard.
- [x] `RD-702` Audit XSS, IDOR, CSRF, CORS split, SDK key scoping, rate limiting, and log scrubbing (`docs/security/privacy-audit-phase7.md`).
- [x] `RD-703` Run ingestion load benchmark & PostgreSQL `EXPLAIN ANALYZE` query checks (`scripts/benchmark_ingest.py`).
- [x] `RD-704` Document known limitations (`docs/guides/known-limitations.md`) and finalize privacy checklist report.

## Phase 8 — Ship & Operate *(Gate: reproducible Docker demo + full docs)*
- [x] `RD-801` Production-oriented multi-stage Dockerfiles (`api`, `dashboard`, `sample-app`) + Compose stack with healthchecks & non-root users.
- [x] `RD-802` Full GitHub Actions CI (lint, typecheck, unit, Postgres integration, build, E2E, image build).
- [x] `RD-803` Deterministic demo seed/reset script (`scripts/seed_demo.py`) & backup/restore verification script (`scripts/verify_backup_restore.ps1`).
- [x] `RD-804` Finalize docs (SDK guide, env config, testing guide, deployment guide, demo script, updated README).

## Phase 9 — Advanced: Controlled Playwright Replay *(Gate: safe replay + divergence report)*
- [x] `RD-901` Add Alembic migration for `replay_plans`, `replay_runs`, `replay_steps`.
- [x] `RD-902` Implement plan translator (supported `navigate`, `click` actions) & editable replay plan API + UI.
- [x] `RD-903` Build isolated `apps/replay-worker` container with domain allowlist, resolved-IP SSRF/redirect blocking, resource/time limits, and disposable contexts.
- [x] `RD-904` Store step status, divergence details, and failure screenshots; implement starter Playwright `.spec.ts` export.
- [x] `RD-905` Test happy-path replay, timeout/divergence, SSRF/redirect block (metadata & private IPs), and export syntax validity.
