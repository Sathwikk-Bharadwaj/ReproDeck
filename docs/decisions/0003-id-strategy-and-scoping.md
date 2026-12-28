# ADR-0003: Internal UUID PKs and Project-Scoped Client IDs

- **Date:** 2026-12-28
- **Status:** Accepted

## Context
Project book §13.3 requests UUIDs for externally exposed resources, while §13.4 and §14.3 show prefixed ULID-style IDs (`evt_...`, `ses_...`, `prj_...`). Crucially, `event_id` and `session_id` are generated client-side by an **untrusted browser**. If those client IDs are globally unique primary keys, an attacker with Project A's write key could deliberately submit Project B's ID and cause collisions or denial of service.

## Decision
- Use PostgreSQL native **`UUID` (`uuid4`)** primary keys for all server-owned tables (`users`, `workspaces`, `projects`, `sdk_keys`, `sessions`, `events`, `ingestion_batches`, `capsules`, etc.).
- Store client-generated prefixed identifiers (`ses_...`, `evt_...`) in `client_session_id` and `client_event_id` columns with **project-scoped unique constraints**: `UNIQUE (project_id, client_session_id)` and `UNIQUE (project_id, client_event_id)`.
- Dashboard API path parameters (`/api/v1/sessions/{session_id}`, `/api/v1/capsules/{capsule_id}`) use the server UUID so cross-project ambiguity is impossible.

## Alternatives Considered
- **Global unique constraint on client `event_id` / `session_id`**: Rejected — cross-tenant collision/DoS risk.
- **String PKs with custom ULID encoding everywhere**: Rejected — adds encoding complexity and loses strict native Postgres `UUID` validation and 16-byte index efficiency.

## Consequences
- Strong multi-tenant isolation, compact indexes, and automatic FastAPI `UUID` path validation (`422`).
- Preserves readable `ses_...` / `evt_...` references in ingestion payloads, logs, and dashboard timelines.
