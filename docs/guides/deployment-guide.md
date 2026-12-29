# Deployment & Operations Guide

## Full Containerized Stack (`docker-compose.yml`)
- **Database only (local dev):** `docker compose up -d --wait`
- **All 4 services (`postgres`, `api`, `dashboard`, `sample-app`):**
  ```bash
  docker compose --profile app up --build -d
  ```
- API container entrypoint runs `alembic upgrade head` automatically before starting `uvicorn` as unprivileged user `reprodeck`.
- Dashboard runs behind unprivileged `nginxinc/nginx-unprivileged:1.27-alpine` (non-root user `101`) with SPA fallback and security headers (`infra/docker/nginx.conf`).
- Sample app runs `apps/sample-app/server.mjs` serving static assets and the deterministic `/api/cart/*` mock endpoints.

## Hosted Production Checklist
1. Terminate **HTTPS** at a reverse proxy / load balancer.
2. Set `APP_ENV=production`, `SESSION_COOKIE_SECURE=true`, and a CSPRNG `KEY_HASH_PEPPER` (≥32 chars).
3. Restrict `DASHBOARD_ORIGIN` to the exact production HTTPS origin.
4. Set exact `allowed_origins` on every Project (no wildcards).
5. Put PostgreSQL on a private network (never publicly accessible) with automated encrypted backups.
6. Replace the single-process in-memory `RateLimiter` with a Redis implementation before running multiple API replicas.

## Migrations, Retention & Rollback
- Forward: `cd apps/api && alembic upgrade head`
- Roll back one revision: `alembic downgrade -1` (all migrations `0001`–`0004` are tested reversible).
- **Retention sweep:** `python scripts/purge_expired_sessions.py` (safe `--dry-run` default); pass `--apply` from cron/scheduler to delete raw sessions past `retention_days` while preserving linked Bug Capsules (`ON DELETE SET NULL` + snapshot/notes intact) and clearing expired `user_sessions`.
- **Isolated replay worker (Phase 9):** Starts separately via `docker compose --profile replay up -d` (no database access, `replay_isolated` network, non-root `pwuser`, resource/time caps, mandatory `REPLAY_WORKER_TOKEN` >= 32 chars in staging/production).
- **Backup & restore drill (Windows PowerShell):**
  ```powershell
  .\scripts\verify_backup_restore.ps1
  ```
  Dumps the running database into a disposable database, verifies table count parity, and drops the temp DB.

## Key Rotation Procedure
1. Rotate SDK write keys from **Project → SDK Keys → Rotate** (revokes old key atomically and returns replacement once).
2. `KEY_HASH_PEPPER` rotation invalidates stored hashes; plan a maintenance window or versioned pepper lookup before rotating in production.
