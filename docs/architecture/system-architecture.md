# System Architecture Overview

## 1. Architectural Style: Modular Monolith

ReproDeck starts as a **modular monolith** (see [ADR-0001](../decisions/0001-modular-monolith.md)):
- **One FastAPI backend** (`apps/api`) with strict internal module boundaries (`api/v1` → `services` → `repositories` → `models`).
- **One PostgreSQL database** (relational integrity + `JSONB` for versioned event metadata).
- **One React + TypeScript dashboard** (`apps/dashboard`).
- **One distributable TypeScript browser SDK** (`packages/browser-sdk`).
- **One deterministic sample app** (`apps/sample-app`) used for demos and E2E verification.
- **No Redis, Celery, Kafka, or Kubernetes on day one.** An isolated Playwright replay worker container (`apps/replay-worker`) is introduced only in Phase 9.

```mermaid
flowchart LR
    subgraph Host["Host Browser (Untrusted Origin)"]
        App["Instrumented Web App / Sample App"]
        SDK["@reprodeck/browser SDK"]
        App -->|"DOM, route, errors, fetch"| SDK
    end

    subgraph API["FastAPI Backend (Modular Monolith)"]
        Ingest["Ingestion Router (/api/v1/ingest/events)"]
        DashAPI["Management & Query Routers (/api/v1/*)"]
        Auth["Auth & Session Service"]
        San["Validation & Redaction Service"]
        Svc["Project, Session & Capsule Services"]
        Repo["SQLAlchemy Repositories"]
        Obs["Structured Logging, Request ID & Health"]
        Ingest --> San --> Svc --> Repo
        DashAPI --> Auth --> Svc
    end

    DB[("PostgreSQL")]
    Repo --> DB

    subgraph Dev["Developer Browser (Dashboard Origin)"]
        Dash["React + TypeScript Dashboard"]
    end

    Dash -->|"HttpOnly Cookie + Origin/CSRF Check"| DashAPI
    SDK -->|"Bearer Write Key + Ingest CORS"| Ingest

    subgraph Replay["Phase 9 Only (Isolated Container)"]
        Worker["Playwright Replay Worker"]
        Target["Allowlisted Test App"]
        Svc -.-> Worker
        Worker -.->|"Egress-restricted"| Target
    end
```

## 2. Internal Backend Layering (`apps/api/app/`)

1. **`core/`** — Settings (`pydantic-settings`), structured JSON logging with `request_id`, security (`Argon2id` + `HMAC-SHA256`), unified error envelope handlers, rate-limiter protocol (in-memory MVP implementation), and CORS policy helpers.
2. **`api/v1/`** — Thin HTTP routers: parse path/query/body, enforce auth dependency, call one service method, return typed response schema. **No SQL queries or business rules in routers.**
3. **`schemas/`** — Pydantic v2 DTOs for requests, responses, and versioned event payloads.
4. **`services/`** — Pure domain/business logic: authorization checks, key rotation, envelope + per-event validation, defense-in-depth redaction, idempotent ingestion, sequence-gap & completeness computation, capsule lifecycle transitions, retention/deletion, audit logging.
5. **`repositories/`** — Explicit SQLAlchemy 2.x queries (`select`, bulk `INSERT ... ON CONFLICT DO NOTHING`, cursor pagination). Every query takes `project_id` or `workspace_id` explicitly so cross-tenant reads cannot happen accidentally.
6. **`models/` & `db/`** — ORM definitions, engine/session factory, Alembic migrations.

## 3. Browser SDK Architecture (`packages/browser-sdk/`)

- **Session Manager:** Generates/resumes a per-tab `ses_...` ID and monotonic `sequence_no` persisted together in `sessionStorage` (see [ADR-0008](../decisions/0008-ordering-and-retention.md)). Supports inactivity timeout, max session duration, and `identifySession()`.
- **Event Collectors:** Opt-in, individually toggleable observers for `page.view`, `route.change`, `interaction.click` (default `false`), `console.error`, `window.error`, `promise.rejection`, and `network.completed`. All wrapped in `try/catch` with self-exclusion so the SDK never captures its own ingestion requests or crashes the host app.
- **Privacy & Redaction Engine:** Runs *before* events enter the queue. Blocks sensitive selectors, refuses input values/cookies/storage/headers/bodies, strips URL query strings and fragments, redacts secret patterns in messages/stacks, caps string/stack lengths.
- **Normalizer:** Converts observations to canonical Event Schema v1 with `event_id` (`evt_...`), `sequence_no`, `occurred_at` (UTC ISO 8601), `payload_version: 1`, and sanitized `data`.
- **Transport & Batch Queue:** Bounded in-memory queue (drops counted honestly, never unbounded memory growth). Flushes on batch size threshold, timer interval, or `pagehide`/`visibilitychange` via `fetch(..., { keepalive: true })` (respecting the 64 KiB cap; see [ADR-0006](../decisions/0006-sdk-transport-keepalive.md)). Bounded exponential backoff + jitter on transient failures only (`429`, `5xx`, network error).

## 4. Trust Boundaries & Dual CORS Policies

| Boundary | Credential | Allowed Origin | Server Guarantees |
|---|---|---|---|
| **TB1: Host App → Ingestion API** | `Authorization: Bearer <rdk_...>` (write-only, scoped to 1 project) | Per-project `allowed_origins` (`credentials: false`) | Write key cannot read data or mutate settings; strict byte/count/rate limits; defense-in-depth validation & redaction |
| **TB2: Dashboard → Management/Query API** | `HttpOnly`, `SameSite=Lax`, `Secure` (prod) opaque session cookie | Exact `DASHBOARD_ORIGIN` (`credentials: true`) | `Origin`/CSRF check on mutations; workspace/project membership enforced on **every** route |
| **TB3: API → PostgreSQL** | Env-configured DB DSN (never in source/image) | Internal Docker network | Parameterized SQLAlchemy queries; explicit FK/cascade policies |
| **TB4: Replay Worker (Phase 9)** | Ephemeral job payload (no stored user creds) | Isolated Docker network (`replay-net`) | Domain allowlist; resolved-IP SSRF/redirect block (private/link-local/metadata IPs); CPU/mem/time/concurrency caps |

## 5. Future Evolution Path (Not Built in MVP)

When measured throughput or operational requirements justify it, the modular boundaries allow extracting:
1. Ingestion API → durable queue (e.g., Redis Streams / SQS) → batch event processor.
2. Screenshots / replay artifacts → object storage (S3-compatible) with lifecycle TTLs.
3. In-memory rate limiter → Redis-backed limiter (same Python `Protocol`).
4. Structured logs → OpenTelemetry traces & metrics across API, DB, and replay workers.
