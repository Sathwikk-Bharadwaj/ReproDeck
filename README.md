# ReproDeck

> **Status: Phases 0–9 Complete & Deployed Live on Railway**  
> ReproDeck's complete software engineering roadmap — FastAPI modular monolith, PostgreSQL 16 (migrations `0001`–`0004`, batched multi-row ingest, retention sweep), `@reprodeck/browser` SDK, deterministic checkout-bug `apps/sample-app`, dark React/TS dashboard, Bug Capsules, V1 search & authenticated share links, live Playwright E2E, multi-stage Dockerfiles, full CI, demo seed/reset, backup/restore drill, isolated SSRF-safe `apps/replay-worker`, and `.spec.ts` export — is implemented, verified, and live.

## Live Demo (Production — Railway)

- **Developer Dashboard:** https://dashboard-production-bb68342b.up.railway.app
- **Sample Checkout App:** https://sample-app-production-c9c1615d.up.railway.app
- **Architecture:** `api`, `Postgres`, and the isolated Playwright `replay-worker` run **strictly on Railway's private internal network** with zero public URLs. The dashboard nginx server proxies `/api/` same-origin so `HttpOnly` + `SameSite=Lax` + `Secure` cookies work cleanly without downgrading cookie security.

*Try it live:* register an account in the Dashboard → create a Project allowing `https://sample-app-production-c9c1615d.up.railway.app` → issue a write key → paste it into the Sample App → trigger the `SAVE50` checkout bug → inspect the Bug Capsule & run **Controlled Replay**!

ReproDeck is a developer-first browser bug investigation platform that captures privacy-filtered interaction events and safe diagnostic metadata, groups them into sessions, and packages them into shareable **Bug Capsules** with chronological investigation timelines.

*Working project name. Perform name, domain, and trademark checks before any public launch.*

## What ReproDeck Does (and Does Not) Promise

- **Does:** Turn vague browser bug reports into structured, inspectable evidence with honest capture-completeness warnings and privacy-first defaults.
- **Does not:** Guarantee automatic reproduction of every bug, prove root causes automatically, record raw passwords/cookies/headers/bodies by default, or claim deterministic recreation of the original browser runtime.

## Local Development Quick Start (Phase 1)

1. **Copy environment template:**
   ```bash
   cp .env.example .env
   ```
2. **Start PostgreSQL (loopback-only, named Docker volume):**
   ```bash
   docker compose up -d
   ```
3. **Run FastAPI backend:**
   ```bash
   cd apps/api
   python -m venv .venv
   # Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
   pip install -e ".[dev]"
   uvicorn app.main:app --reload --port 8000
   ```
   Verify: `http://localhost:8000/api/v1/health/live` and `http://localhost:8000/api/v1/health/ready`.
4. **Run Dashboard & SDK workspace:**
   ```bash
   pnpm install
   pnpm --filter @reprodeck/dashboard dev
   ```
   Open `http://localhost:5173`.
5. **Run all automated checks:**
   ```bash
   # Backend (from apps/api)
   ruff check . && ruff format --check . && mypy app && pytest
   # Dashboard & SDK (from repo root)
   pnpm run typecheck && pnpm run lint && pnpm run test && pnpm run build
   ```

## Architecture Status (Modular Monolith)

| Component | Path | Stack | Status |
|---|---|---|---|
| Backend API | `apps/api` | Python 3.13, FastAPI, Pydantic v2, SQLAlchemy 2.x, Alembic | Implemented + batched ingest + replay API + Dockerfile (Phases 2–9) |
| Database | Docker volume | PostgreSQL 16 (`reprodeck_pgdata`) | Migrations `0001`–`0004` + retention sweep + backup drill (Phases 2–9) |
| Developer Dashboard | `apps/dashboard` | React 19, TypeScript, Vite 6, Tailwind CSS 4 | Implemented + Controlled Replay tab + unprivileged nginx (Phases 5–9) |
| Browser SDK | `packages/browser-sdk` | TypeScript (`@reprodeck/browser`) | Collectors, masking, batching, retry (Phase 4) |
| Sample App | `apps/sample-app` | React + Vite + Node mock server | Deterministic checkout bug + Dockerfile (Phases 4, 8) |
| E2E Tests | `tests/e2e` | Playwright Chromium | Live 5-service acceptance + Controlled Replay E2E passing (Phases 7, 9) |
| Isolated Replay Worker | `apps/replay-worker` | Node 22, TypeScript, `playwright-core` | Isolated SSRF/redirect-guarded worker + container verified (Phase 9) |

## Documentation Index

### Product (`docs/product/`)
- [PRD & Functional Requirements](docs/product/prd.md)
- [Screens, Wireframes & Design System](docs/product/wireframes.md)
- [Phased Backlog](docs/product/backlog.md)

### Architecture & API (`docs/architecture/`, `docs/api/`)
- [System Architecture Overview](docs/architecture/system-architecture.md)
- [Data Model & Database Schema](docs/architecture/data-model.md)
- [API Contract (`/api/v1`)](docs/api/api-contract.md)
- [Canonical Event Schema v1 (`JSON Schema`)](docs/api/event-v1.schema.json)
- [Shared Event Fixtures](tests/fixtures/)

### Security & Governance (`docs/security/`)
- [Threat Model & Privacy Policy](docs/security/threat-model.md)

### Architecture Decision Records (`docs/decisions/`)
- [ADR-0001: Modular Monolith Starting Architecture](docs/decisions/0001-modular-monolith.md)
- [ADR-0002: Opaque Server-Side Dashboard Sessions](docs/decisions/0002-dashboard-auth-sessions.md)
- [ADR-0003: Internal UUID PKs and Project-Scoped Client IDs](docs/decisions/0003-id-strategy-and-scoping.md)
- [ADR-0004: SDK Key Hashing vs Password Hashing](docs/decisions/0004-key-and-password-hashing.md)
- [ADR-0005: Partial Batch Ingestion & Idempotency](docs/decisions/0005-partial-batch-ingestion.md)
- [ADR-0006: Browser SDK Lifecycle Flush (`fetch` keepalive)](docs/decisions/0006-sdk-transport-keepalive.md)
- [ADR-0007: One Environment per Project](docs/decisions/0007-project-environment-model.md)
- [ADR-0008: Event Ordering & Capsule Preservation on Deletion](docs/decisions/0008-ordering-and-retention.md)

## Development Roadmap

| Phase | Focus | Status |
|---|---|---|
| 0 — Discovery | PRD, architecture, schemas, threat model, ADRs, backlog | Complete |
| 1 — Foundations | Git, workspace, Compose Postgres, API/dashboard/SDK shells, CI | Complete |
| 2 — Backend Core | Models, migrations, auth, workspaces, projects, SDK keys | Complete |
| 3 — Ingestion | Event validation, redaction, idempotent batch ingest, session query | Complete |
| 4 — Browser SDK | Collectors, masking, batching, retry, sample checkout app | Complete |
| 5 — Dashboard | Design system, overview, projects, sessions, timeline | Complete |
| 6 — Capsules (+ V1) | Capsule lifecycle, notes, completeness, search/filters, share links | Complete |
| 7 — Quality | E2E acceptance, security/IDOR/XSS tests, load check, privacy audit | Complete |
| 8 — Ship | Dockerfiles, CI pipeline, logging, backups, demo seed/reset | Complete |
| 9 — Advanced | Isolated Playwright replay worker, divergence & `.spec.ts` export | Complete |

See [CONTRIBUTING.md](CONTRIBUTING.md) for branching, commit, and pull-request standards.
