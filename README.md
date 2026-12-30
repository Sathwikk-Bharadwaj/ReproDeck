<div align="center">

<img src="docs/assets/reprodeck-banner.svg" alt="ReproDeck — Privacy-First Browser Bug Investigation Platform" width="100%" />

<br />

<p>
  <img alt="Roadmap Status" src="https://img.shields.io/badge/Phases_0--9-Complete-10B981?style=flat-square&labelColor=0F172A" />
  <img alt="Backend" src="https://img.shields.io/badge/FastAPI-Python_3.13-38BDF8?style=flat-square&labelColor=0F172A" />
  <img alt="Database" src="https://img.shields.io/badge/PostgreSQL-16-60A5FA?style=flat-square&labelColor=0F172A" />
  <img alt="Frontend" src="https://img.shields.io/badge/React_19-TypeScript-3B82F6?style=flat-square&labelColor=0F172A" />
  <img alt="Replay" src="https://img.shields.io/badge/Playwright-SSRF--Guarded_Replay-F59E0B?style=flat-square&labelColor=0F172A" />
  <img alt="Privacy" src="https://img.shields.io/badge/Privacy-Default--Deny-34D399?style=flat-square&labelColor=0F172A" />
</p>

<p>
  <a href="#live-demo">Live Demo</a> ·
  <a href="#how-it-works">How It Works</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#benchmarks--verification">Benchmarks</a> ·
  <a href="#security--privacy">Security</a> ·
  <a href="#local-quick-start">Quick Start</a> ·
  <a href="#documentation">Docs</a>
</p>

</div>

---

**ReproDeck** is a developer-first browser bug investigation platform. It captures privacy-filtered interaction events and safe diagnostic metadata, groups them into chronological sessions, packages them into shareable **Bug Capsules**, and runs isolated, SSRF-guarded **Controlled Replay** attempts with Playwright `.spec.ts` export.

> *Working project name. Perform name, domain, and trademark checks before any public launch.*

<table>
  <tr>
    <td width="33%" valign="top">
      <h4>The Problem</h4>
      Vague reports like <em>"checkout broke"</em> waste hours of back-and-forth across logs, screenshots, and unverified guesses.
    </td>
    <td width="33%" valign="top">
      <h4>The Approach</h4>
      Default-deny browser telemetry → idempotent ingestion → shareable <strong>Bug Capsules</strong> with capture-gap warnings and structured notes.
    </td>
    <td width="33%" valign="top">
      <h4>Honest Boundaries</h4>
      Never records passwords, cookies, headers, or bodies by default — and explicitly distinguishes <em>controlled replay</em> from deterministic runtime recreation.
    </td>
  </tr>
</table>

---

## Live Demo

> **Note:** Services run on Railway with **sleep-when-idle enabled** and may be paused between demos/interviews to preserve trial credits. Wake or redeploy from the Railway dashboard before presenting (start `Postgres` first, then the remaining services).

| Surface | URL | Purpose |
|---|---|---|
| **Developer Dashboard** | [dashboard-production-bb68342b.up.railway.app](https://dashboard-production-bb68342b.up.railway.app) | Workspaces, projects, write keys, timelines, Bug Capsules & Controlled Replay |
| **Sample Checkout App** | [sample-app-production-c9c1615d.up.railway.app](https://sample-app-production-c9c1615d.up.railway.app) | Deterministic `SAVE50` checkout-bug storefront + privacy decoy fields |

`api`, `Postgres`, and `replay-worker` live strictly on Railway's **private internal network** with zero public URLs. The dashboard's unprivileged `nginx` container proxies `/api/` same-origin so `HttpOnly` + `SameSite=Lax` + `Secure` cookies work cleanly without downgrading cookie policy.

**Try the end-to-end flow:**
1. Register an account in the **Dashboard** and create a Project allowing `https://sample-app-production-c9c1615d.up.railway.app`.
2. Issue a one-time **SDK Write Key** and paste it into the **Sample Checkout App**.
3. Trigger the deterministic **`SAVE50`** coupon bug (returns HTTP `500` + client `TypeError`) and optionally interact with the privacy decoys (`password`, `data-private`, `?token=DECOY_URL_SECRET`).
4. Open the captured session → inspect the chronological timeline (confirming decoys were dropped) → create a **Bug Capsule** → run **Controlled Replay** or export a Playwright `.spec.ts`.

---

## How It Works

<div align="center">
  <img src="docs/assets/investigation-flow.svg" alt="Investigation Flow: 01 Capture, 02 Ingest, 03 Package, 04 Replay" width="100%" />
</div>

### Key Capabilities

- **Privacy-First Browser SDK (`@reprodeck/browser`):** Session tracking, console error & safe network metadata capture, `maskAllInputs: true`, `captureText: false`, URL query/fragment stripping, `[data-private]` / `.sensitive` exclusions, batching, bounded retries, and `fetch(..., { keepalive: true })` lifecycle flush.
- **Idempotent Partial Batch Ingestion:** Schema-strict Event v1 validation (`extra="forbid"`), server-side defense-in-depth redaction, batched multi-row `INSERT ... ON CONFLICT DO NOTHING`, and sequence-gap completeness detection.
- **Bug Capsules & Investigation Workspace:** 3-pane chronological timeline, network failure correlation, Context Snapshots, **Observation vs Hypothesis** notes, V1 search/filtering, and authenticated share links — preserved across raw session deletion (`ON DELETE SET NULL`).
- **Controlled Playwright Replay (Isolated Worker):** Runs in a separate container with zero database access, timing-safe worker token auth, concurrency capping, dual-layer SSRF protection, manual redirect checking, divergence reporting, screenshots, and `.spec.ts` export.
- **Operational Readiness:** Structured redacted logging, Alembic migrations `0001`–`0004`, dry-run-by-default retention sweep (`scripts/purge_expired_sessions.py`), demo seed/reset, multi-stage Dockerfiles, GitHub Actions CI, and verified PostgreSQL backup/restore drill.

---

## Architecture

ReproDeck is built as a **modular monolith** paired with a single isolated browser-execution worker — clean separation of API routes, services, repositories, and schemas without premature microservice complexity ([ADR-0001](docs/decisions/0001-modular-monolith.md)).

```mermaid
flowchart LR
    subgraph Browser["Target Web App (Browser)"]
        SDK["@reprodeck/browser SDK\nmasking · batching · keepalive"]
    end

    subgraph Edge["Dashboard & Proxy"]
        Dash["React 19 + TS Dashboard\nunprivileged nginx :8080"]
    end

    subgraph Private["Private Internal Network"]
        API["FastAPI Modular Monolith\nroutes → services → repos"]
        DB[("PostgreSQL 16\nmigrations 0001–0004")]
        Worker["Isolated replay-worker\nNode 22 + playwright-core\nzero DB access"]
    end

    Target["Allowlisted Target URL\n(SSRF & redirect guarded)"]

    SDK -- "HTTPS write key\n/api/v1/ingest" --> Dash
    Dash -- "same-origin proxy\n/api/*" --> API
    API -- "SQLAlchemy 2.x\nbatched INSERT" --> DB
    API -- "X-Replay-Worker-Token\nprivate HTTP" --> Worker
    Worker -. "maxRedirects: 0\ncontext.route IP check" .-> Target
```

| Component | Path | Stack | Responsibility |
|---|---|---|---|
| **Backend API** | `apps/api` | Python 3.13, FastAPI, Pydantic v2, SQLAlchemy 2.x, Alembic | Auth, workspaces, projects, SDK keys, ingestion, capsules, replay orchestration |
| **Database** | Docker volume | PostgreSQL 16 (`reprodeck_pgdata`) | Relational isolation, unique project-scoped IDs, migrations `0001`–`0004` |
| **Dashboard** | `apps/dashboard` | React 19, TypeScript, Vite 6, Tailwind CSS 4, nginx | Developer UI, timeline inspector, Bug Capsules, Replay tab, `/api/` proxy |
| **Browser SDK** | `packages/browser-sdk` | TypeScript (`@reprodeck/browser`) | Privacy-filtered event capture, normalization, batching, bounded retry |
| **Replay Worker** | `apps/replay-worker` | Node 22, TypeScript, `playwright-core` | Isolated browser replay, SSRF/redirect guards, divergence + screenshots |
| **Sample App** | `apps/sample-app` | React, Vite, Node mock server | Deterministic `SAVE50` checkout bug & privacy decoy testbed |
| **E2E Suite** | `tests/e2e` | Playwright Chromium | Full 5-service acceptance, replay, SSRF rejection & IDOR checks |

---

## Benchmarks & Verification

Measured directly against PostgreSQL 16 via `scripts/benchmark_ingest.py` (`40` batches × `25` events = `1,000` events, full auth + validation + redaction + idempotency + gap detection + commit — see [Privacy & Audit Report](docs/security/privacy-audit-phase7.md)):

| Metric | Before (Phase 7 loop) | After (Phase 9 batched) | Result |
|---|---:|---:|---|
| Total ingest time (`1,000` events) | `3.45 s` | `1.82 s` | **1.89× faster** |
| Throughput | `289.9 ev/s` | `548.9 ev/s` | Batched `ON CONFLICT DO NOTHING` |
| Batch latency (`p50` / `p95` / `max`) | `83.2` / `102.2` / `118.9 ms` | `43.6` / `53.1` / `60.6 ms` | **~48% lower latency** |
| Timeline query (`50` events) | — | `0.822 ms` | `Bitmap Index Scan` (`ix_events_session_type_seq`) |
| Sessions list query (`50` rows) | — | `0.063 ms` | `Index Only Scan` (`ix_sessions_project_last_event`) |

**Automated test suites:**

- **Backend (`pytest`):** 33 integration & unit tests passing (0 skipped) against live PostgreSQL 16
- **Browser SDK (`vitest`):** 12 tests covering collectors, masking, URL stripping, batching & retries
- **Dashboard (`vitest`):** 10 tests covering timelines, XSS safety, capsules & `ReplayPanel`
- **Replay Worker:** 8 tests including live `302 → 169.254.169.254` redirect blocking
- **End-to-End (`Playwright`):** Full 5-service acceptance suite (`acceptance.spec.ts`), SSRF `422` rejection, `.spec.ts` export, screenshot `200`, and cross-workspace IDOR `404`
- **Static Quality:** `ruff check`, `ruff format --check`, strict `mypy app`, workspace `typecheck`, `lint`, and Docker multi-stage builds

---

## Security & Privacy

Security is enforced in depth rather than trusted to a single layer. Full details live in [Threat Model](docs/security/threat-model.md) and [Phase 7 Audit](docs/security/privacy-audit-phase7.md).

| Control | Implementation |
|---|---|
| **Default-deny capture** | `maskAllInputs: true`, `captureText: false`, `clicks: false`, `stripQueryParams: true`, `stripFragments: true`; ignores `input[type="password"]`, `[data-private]`, `.sensitive` |
| **Strict schema & redaction** | Pydantic `extra="forbid"` on Event Schema v1 plus server-side URL/message/stack redaction |
| **Key & session separation** | SDK write keys are HMAC-hashed (`KEY_HASH_PEPPER`) and rejected by dashboard endpoints (`401`); dashboard uses opaque server-side `HttpOnly` cookies ([ADR-0002](docs/decisions/0002-dashboard-auth-sessions.md), [ADR-0004](docs/decisions/0004-key-and-password-hashing.md)) |
| **Tenant isolation** | Every query scopes through `workspace_members` (returning `404` on foreign resources); client IDs use project-scoped `UNIQUE (project_id, ...)` ([ADR-0003](docs/decisions/0003-id-strategy-and-scoping.md)) |
| **XSS prevention** | `dangerouslySetInnerHTML` banned via ESLint; event payloads and notes render strictly as React text nodes |
| **Dual-layer SSRF guard** | Enforced in both `replay_url_guard.py` and `apps/replay-worker/src/ssrf.ts`: blocks non-HTTP(S), credentials, RFC1918, CGNAT, link-local/metadata (`169.254.169.254`, `fe80::/10`, `fd00:ec2::254`, `::ffff:169.254.169.254`), and `301`/`302`/`303`/`307`/`308` redirects via manual `maxRedirects: 0` inspection |
| **Safe logging & retention** | Recursive log redaction strips secrets/tokens/passwords/cookies; `scripts/purge_expired_sessions.py` defaults to `--dry-run` and preserves Bug Capsules (`ON DELETE SET NULL`) |

---

## Local Quick Start

```bash
# 1. Configure environment
cp .env.example .env

# 2. Start PostgreSQL 16 (loopback-only, named Docker volume)
docker compose up -d --wait

# 3. Run FastAPI backend
cd apps/api
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -e ".[dev]"
alembic upgrade head
uvicorn app.main:app --reload --port 8000

# 4. Run Dashboard & SDK workspace (from repo root)
pnpm install
pnpm --filter @reprodeck/dashboard dev
```

Verify health endpoints: `http://localhost:8000/api/v1/health/live` · `http://localhost:8000/api/v1/health/ready` · Dashboard at `http://localhost:5173`.

**Seed the local demo scenario** (prints a one-time SDK write key for `apps/sample-app`):

```bash
python scripts/seed_demo.py --reset
```

**Run full verification suite:**

```bash
# Backend (from apps/api)
ruff check . && ruff format --check . && mypy app && pytest -v

# Frontend, SDK & Replay Worker (from repo root)
pnpm run typecheck && pnpm run lint && pnpm run test && pnpm run build
```

---

## Repository Layout

```text
ReproDeck/
├── apps/
│   ├── api/                 # FastAPI backend, Alembic migrations (0001–0004), pytest suite
│   ├── dashboard/           # React 19 + TypeScript + Tailwind v4 UI & unprivileged nginx
│   ├── replay-worker/       # Isolated Playwright worker with SSRF & redirect guards
│   └── sample-app/          # Deterministic SAVE50 checkout bug & privacy decoy storefront
├── packages/
│   └── browser-sdk/         # @reprodeck/browser TypeScript SDK
├── scripts/                 # benchmark_ingest.py, purge_expired_sessions.py, seed_demo.py, backup drill
├── infra/docker/            # Production nginx reverse-proxy template
├── tests/
│   ├── e2e/                 # Live 5-service Playwright acceptance tests
│   └── fixtures/            # Shared redaction & canonical event fixtures
└── docs/                    # PRD, architecture, API schema, ADRs, security audit, guides & assets
```

---

## Documentation

<details>
<summary><strong>Browse Full Documentation Index & Architecture Decision Records (ADRs)</strong></summary>

<br />

**Product & Guides**
- [PRD & Functional Requirements](docs/product/prd.md) · [Wireframes & Design System](docs/product/wireframes.md) · [Phased Backlog](docs/product/backlog.md)
- [Five-Minute Demo Script](docs/guides/demo-script.md) · [SDK Integration Guide](docs/guides/sdk-guide.md) · [Environment Config](docs/guides/env-config.md)
- [Deployment Guide](docs/guides/deployment-guide.md) · [Testing Guide](docs/guides/testing-guide.md) · [Known Limitations](docs/guides/known-limitations.md)

**Architecture, API & Security**
- [System Architecture Overview](docs/architecture/system-architecture.md) · [Data Model & Schema](docs/architecture/data-model.md)
- [API Contract (`/api/v1`)](docs/api/api-contract.md) · [Event Schema v1 (`JSON Schema`)](docs/api/event-v1.schema.json) · [Shared Fixtures](tests/fixtures/)
- [Threat Model & Privacy Policy](docs/security/threat-model.md) · [Phase 7 Audit & Benchmarks](docs/security/privacy-audit-phase7.md)

**Architecture Decision Records**
- [ADR-0001: Modular Monolith Starting Architecture](docs/decisions/0001-modular-monolith.md)
- [ADR-0002: Opaque Server-Side Dashboard Sessions](docs/decisions/0002-dashboard-auth-sessions.md)
- [ADR-0003: Internal UUID PKs and Project-Scoped Client IDs](docs/decisions/0003-id-strategy-and-scoping.md)
- [ADR-0004: SDK Key Hashing vs Password Hashing](docs/decisions/0004-key-and-password-hashing.md)
- [ADR-0005: Partial Batch Ingestion & Idempotency](docs/decisions/0005-partial-batch-ingestion.md)
- [ADR-0006: Browser SDK Lifecycle Flush (`fetch` keepalive)](docs/decisions/0006-sdk-transport-keepalive.md)
- [ADR-0007: One Environment per Project](docs/decisions/0007-project-environment-model.md)
- [ADR-0008: Event Ordering & Capsule Preservation on Deletion](docs/decisions/0008-ordering-and-retention.md)

</details>

<details>
<summary><strong>Development Roadmap (Phases 0–9 Complete)</strong></summary>

<br />

| Phase | Focus | Status |
|---|---|---|
| **0 — Discovery** | PRD, architecture, schemas, threat model, ADRs, backlog | Complete |
| **1 — Foundations** | Monorepo, Compose Postgres, API/dashboard/SDK shells, CI | Complete |
| **2 — Backend Core** | Models, migrations, auth, workspaces, projects, SDK keys | Complete |
| **3 — Ingestion** | Event validation, redaction, idempotent batch ingest, session query | Complete |
| **4 — Browser SDK** | Collectors, masking, batching, retry, sample checkout app | Complete |
| **5 — Dashboard** | Design system, overview, projects, sessions, timeline | Complete |
| **6 — Capsules (+ V1)** | Capsule lifecycle, notes, completeness, search/filters, share links | Complete |
| **7 — Quality** | E2E acceptance, security/IDOR/XSS tests, load check, privacy audit | Complete |
| **8 — Ship** | Dockerfiles, CI pipeline, logging, backups, demo seed/reset | Complete |
| **9 — Advanced** | Isolated Playwright replay worker, divergence & `.spec.ts` export | Complete |

</details>

---

<div align="center">

See [CONTRIBUTING.md](CONTRIBUTING.md) for branching, commit, and pull-request standards.

</div>
