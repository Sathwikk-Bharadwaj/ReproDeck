# ReproDeck — Product Requirements Document (PRD)

- **Version:** 1.0 (Phase 0 Discovery)
- **Date:** 2026-12-28
- **Source of truth:** *ReproDeck — The Complete Software Engineering Project Book* (Edition 1.0)
- **Status:** Draft awaiting Phase 0 sign-off

## 1. Executive Summary

ReproDeck is a developer-focused browser bug investigation platform. It captures privacy-filtered interaction events and safe diagnostic metadata from an instrumented web application, groups them into sessions, and packages them into shareable **Bug Capsules** with chronological investigation timelines.

> *"Stop guessing what happened. Inspect the evidence."*

## 2. Problem Statement

Browser bugs frequently depend on interaction sequence, route, timing, viewport, console errors, and API failures. A typical support ticket contains only a symptom (*"Coupon calculation is broken"*). Developers waste time reconstructing steps manually after the original browser state is gone.

## 3. Vision, Positioning & Non-Promises

- **Vision:** Make browser bugs easier to understand by preserving the useful technical context around the moment they occur.
- **Positioning:** Session replay and error monitoring tools (e.g., Sentry, OpenReplay) already exist. ReproDeck focuses on a clear, privacy-first investigation workflow: structured Bug Capsules, readable timelines, honest capture-health warnings, and a staged path to controlled Playwright reproduction.
- **Explicit non-promises:**
  - Does not guarantee automatic reproduction of every bug.
  - Does not capture every DOM mutation, network payload, or internal runtime state.
  - Does not prove root cause automatically (recorded facts and hypotheses are always distinguished).
  - Does not replace unit, integration, monitoring, or QA processes.

## 4. Target Users

| Persona | Primary Need | ReproDeck Value |
|---|---|---|
| Frontend Developer | Understand UI state, click order, and JS errors | Timeline, sanitized console diagnostics, route context |
| Full-Stack Developer | Correlate frontend symptoms with API behavior | Network metadata, status, duration, correlation/request IDs |
| QA Engineer | Write clear bug reports and verify fixes | Shareable Bug Capsules, consistent reproduction steps |
| Tech Lead | Reduce investigation churn and standardize reports | Structured evidence and repeatable workflow |
| Support Engineer | Escalate actionable context instead of vague tickets | Authenticated capsule link |

## 5. Scope Boundaries

| Tier | Included |
|---|---|
| **MVP (Phases 0–8)** | Auth & workspaces, projects (1 environment per project), scoped/revocable SDK write keys, batch ingestion API with idempotency & partial-batch isolation, TypeScript browser SDK with opt-in clicks & privacy-first masking, deterministic checkout sample app, Overview dashboard, Session explorer, chronological Timeline with gap/warning indicators, Bug Capsules (lifecycle, notes, completeness, retention/deletion), automated tests, Docker, CI, observability & docs |
| **V1 (Phase 6b)** | Search & multi-field filtering across capsules/sessions (`§7.5`), authenticated internal share links (`FR-09`) |
| **Advanced (Phase 9)** | Replay plan editing, isolated Playwright worker executing supported actions against allowlisted test URL, divergence reporting, failure screenshot, starter `.spec.ts` export (`FR-10`) |
| **Out of scope / Later** | Universal DOM mutation recording, pixel-perfect session playback, AI root-cause diagnosis, mobile native SDKs, multi-region internet-scale ingestion, billing, complex enterprise RBAC, team assignment/comments/notifications (`§7.7`) |

## 6. Core Domain Definitions

- **Workspace:** Top-level team/user boundary owning projects.
- **Project:** One instrumented application + one environment label (`local` | `development` | `test` | `staging` | `production`).
- **SDK Write Key:** High-entropy, ingestion-only, revocable credential scoped to one project. Cannot read dashboard data or change settings.
- **Session:** Bounded period of browser activity inside one tab, keyed by a project-scoped client session ID.
- **Event:** Normalized, schema-versioned observation (`page.view`, `route.change`, `interaction.click`, `console.error`, `window.error`, `promise.rejection`, `network.completed`).
- **Bug Capsule:** Shareable investigation package referencing a session (or time window within it), plus metadata, notes, lifecycle status, and capture-completeness state.
- **Replay Attempt (Phase 9):** Controlled Playwright execution of supported steps against an allowlisted test URL; never represented as deterministic original-runtime replay.

## 7. Functional Requirements

| ID | Requirement | Tier | Summary Acceptance Criteria |
|---|---|---|---|
| FR-00 | User authentication | MVP | User can register (creates default workspace), login, logout, and fetch current profile via secure opaque `HttpOnly` cookie session. Invalid creds return `401`. Rate-limited. |
| FR-01 | Project management | MVP | Authenticated member can create, list, view, rename, archive, and configure projects (allowed origins, retention days). Cross-workspace access denied (`404`/`403`). |
| FR-02 | SDK key lifecycle | MVP | Member can issue, list (prefix only), rotate, and revoke SDK write keys. Raw key is shown **once** on creation and stored only as `HMAC-SHA256` hash. Actions are audit-logged. |
| FR-03 | Event batch ingestion | MVP | `POST /api/v1/ingest/events` authenticates project write key, enforces byte/count/rate limits, validates envelope and each event individually, redacts defense-in-depth, persists valid events idempotently, and isolates malformed events without corrupting valid ones. |
| FR-04 | Session grouping | MVP | Valid events upsert a project-scoped session record tracking `started_at`, `last_event_at`, `route_summary`, `sdk_version`, `browser_family`, `os_family`, `viewport`, and capture warnings. |
| FR-05 | Create & manage capsule | MVP | Member can create a Bug Capsule from a session or bounded time window within it, edit title/severity/tags/summary/ticket_ref, transition status (`draft`/`open`/`investigating`/`resolved`/`wont_fix`), add investigation notes, and delete capsule. |
| FR-06 | View investigation timeline | MVP | Events render deterministically (default `sequence_no` order within a session, with `occurred_at` display & estimated/skew badges), filterable by event type & time window, showing sequence gaps and rejected/dropped warnings. |
| FR-07 | Inspect event safely | MVP | Selecting an event shows sanitized metadata, timestamps (relative + absolute), route, and correlation/request ID. All untrusted text is escaped; no HTML injection possible. |
| FR-08 | Privacy masking & redaction | MVP | Inputs, passwords, payment fields, cookies, storage, headers, request/response bodies, and URL query strings/fragments are excluded/redacted by default on **both** SDK and backend. |
| FR-09 | Authenticated capsule share link | V1 | Member can mint/revoke an internal share link token for a capsule; only authenticated workspace members can open it (no public anonymous URLs by default). |
| FR-10 | Controlled Playwright replay | Advanced | Supported steps (`navigate`, `click`) can be edited as a replay plan, executed in an isolated worker container against an allowlisted URL, reporting per-step results, divergence, failure screenshot, and exporting a starter Playwright test. |
| FR-11 | Data retention & deletion | MVP | Project owner can configure retention period and delete sessions/events/capsules. If a capsule's underlying session or events are deleted/expired, the capsule remains auditable and explicitly displays `Unavailable` / `Partial`. |
| FR-12 | Overview & health | MVP | Overview reports real backend metrics: recent capsules, sessions (last 24h), ingestion errors/rejections, top error types, projects with no recent events. Health routes expose `/api/v1/health/live` and `/api/v1/health/ready`. |

## 8. Key User Stories & Detailed Acceptance Criteria

### US-01: Developer Onboards a Project
**As a** developer, **I want** to create a project and receive a scoped SDK write key and snippet **so that** I can instrument my application safely.
- **Normal:** Creating `Checkout Staging` (`staging`) returns a UUID project ID; issuing a key displays `rdk_...` once alongside an accurate install snippet.
- **Invalid:** Empty name, invalid environment label, or >120 char name returns `422` with structured error envelope.
- **Security:** Reloading the keys page only displays the non-secret prefix, status, and timestamps — never the full key. A write key sent to `GET /api/v1/projects` returns `401`.
- **Failure:** Database error returns `500` with `request_id` and no stack trace or SQL leak.

### US-02: SDK Captures Safe Browser Context Without Harming the Host App
**As a** host-app user, **I want** the ReproDeck SDK to never block my UI, leak my password, or crash my app.
- **Normal:** Navigating `/product` → `/checkout`, clicking `[data-repro-id="apply-coupon"]`, triggering a `500` fetch and a `console.error` emits normalized v1 events under one session ID.
- **Privacy:** Typing into `<input type="password">` or visiting `/checkout?token=secret123#frag` produces **zero** occurrences of `secret123`, password value, `frag`, cookies, `Authorization` headers, or request/response bodies.
- **Boundary:** Queue hitting max size drops oldest events (or per policy), increments `dropped_events_count`, and surfaces a capture warning instead of leaking memory.
- **Failure:** API returning `401`/`403` stops retrying; `503`/network failure retries with bounded exponential backoff + jitter; throwing inside an SDK collector is caught silently (logged only in `debug: true`). ReproDeck's own ingestion URL is never re-instrumented.

### US-03: Developer Investigates a Bug Capsule
**As a** developer, **I want** to turn a broken session into a Bug Capsule and inspect the ordered timeline **so that** I can pinpoint what failed quickly.
- **Normal:** Selecting a session time window creates a capsule in `draft` (or `open`) status; developer transitions `draft -> open -> investigating -> resolved`, adds notes, and sees relative + absolute UTC/local timestamps, sequence order, failed `POST /api/cart/coupon -> 500`, and sanitized `TypeError`.
- **Invalid:** Creating a capsule with `time_end < time_start`, referencing a session from another project, or exceeding the max event window returns `422`/`404`.
- **Edge (honest partial data):** If sequence #3 is missing or a session is deleted later, the capsule timeline explicitly shows a gap warning or `Session unavailable (deleted)` banner rather than silent empty certainty.
- **Security:** Injecting `<img src=x onerror=alert(1)>` in an event error message or capsule note renders strictly as inert plain text. Accessing another workspace's capsule returns `404`.

### US-04: QA Verifies Fix (MVP Manual + Phase 9 Replay)
- **MVP:** QA repeats the checkout flow in `sample-app` and inspects the new session side-by-side in the dashboard to confirm `POST /api/cart/coupon -> 200` and no console errors.
- **Advanced (Phase 9):** Developer reviews an editable replay plan and triggers an isolated Playwright run against `sample-app`; worker reports step-by-step `passed`/`failed`/`partial`/`cancelled` status, divergence notes, failure screenshot, and exports an editable `.spec.ts` test.

## 9. Non-Functional Requirements

| Attribute | Target / Design Rule |
|---|---|
| Security | Auth required on all dashboard routes; server-side workspace/project checks on every query; write-only revocable SDK keys; `Argon2id` passwords; dual CORS policies; CSRF/Origin check on cookie mutations; rate limiting on login & ingest |
| Privacy | Default-deny capture; zero input values, headers, cookies, storage, bodies, or query strings by default; defense-in-depth backend redaction |
| Performance | SDK non-blocking; bounded batch count (max 50 events) and payload bytes (max 64 KiB keepalive / 256 KiB standard ingest); dashboard pagination mandatory (default 50, max 200) |
| Reliability | Idempotent inserts via `(project_id, client_event_id)`; bounded retry with jitter; never acknowledge unpersisted events |
| Maintainability | Modular monolith, typed contracts (Pydantic + TS + JSON Schema), Alembic migrations, automated test pyramid, ADRs |
| Accessibility | Keyboard-navigable timeline & modals, semantic buttons/labels, dark-mode contrast ≥4.5:1 for body text, event types identified by **icon + text label** (never color alone) |
| Portability | Local dev + Docker Compose reproducible from clean checkout |
| Observability | Structured JSON logs with `request_id` (zero secrets); `/health/live` & `/health/ready`; operational metrics for ingestion accepted/duplicate/rejected counts |

## 10. Success Metrics (Measured Post-MVP)

- **Product:** Time from opening capsule to spotting failed event; % sessions with valid batches; % capsules with sufficient reproduction context; SDK overhead in sample app.
- **Engineering:** API p50/p95 ingestion & query latency; accepted/duplicate/rejected event rates; automated test pass rate; zero open privacy/security findings at release gate.
