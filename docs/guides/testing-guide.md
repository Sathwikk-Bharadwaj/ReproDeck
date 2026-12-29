# Testing Guide

## 1. Backend (`apps/api` — pytest + Live PostgreSQL 16)
```powershell
docker compose up -d --wait
cd apps/api
$env:TEST_DATABASE_URL="postgresql+psycopg://reprodeck:reprodeck_dev_password@127.0.0.1:5433/reprodeck"
.\.venv\Scripts\ruff.exe check .
.\.venv\Scripts\ruff.exe format --check .
.\.venv\Scripts\mypy.exe app
.\.venv\Scripts\pytest.exe -v
```
Tests cover health/readiness, unified error envelopes, log secret redaction, Draft 2020-12 JSON Schema fixtures, `Argon2id`/`HMAC-SHA256` crypto, rate limiting, CSRF origin checks, auth/logout revocation, project/key lifecycle, cross-workspace IDOR `404`, Alembic reversibility (`0001`–`0004`), partial-batch ingestion, batched multi-row idempotency/conflicts, clock skew, sequence gaps, overview metrics, Bug Capsules lifecycle, V1 search/SQLi safety, authenticated share links, deleted-session capsule preservation, replay SSRF guards, `.spec.ts` escaping, worker-down handling, and retention sweep dry-run/apply.

## 2. Browser SDK, Dashboard, Sample App & Replay Worker (Vitest + RTL + ESLint)
```bash
pnpm run typecheck
pnpm run lint
pnpm run test
pnpm run build
```

## 3. Playwright E2E Acceptance (`tests/e2e`)
```powershell
$env:PLAYWRIGHT_BROWSERS_PATH="D:\.ms-playwright" # optional: keeps Chromium off C:
# Start PostgreSQL (5433), API (8000), replay-worker (8090), Dashboard (5173), Sample App (5174) on 127.0.0.1
pnpm --filter @reprodeck/e2e test:e2e
```
Executes Book §20.5 steps 1–9 live, plus Controlled Replay plan save, `169.254.169.254` SSRF block (`422`), `.spec.ts` export (`200`), live isolated worker execution + authenticated screenshot (`200`), and unauthorized-account capsule/replay-plan denial (`404`).

## 4. Ingestion Benchmark & Query Plan Check
```powershell
cd apps/api
.\.venv\Scripts\python.exe ..\..\scripts\benchmark_ingest.py
```
