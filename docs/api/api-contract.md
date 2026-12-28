# ReproDeck API Contract (`/api/v1`)

## 1. Global Conventions

- **Prefix:** `/api/v1`
- **Format:** `application/json` (UTF-8), ISO 8601 UTC timestamps ending in `Z` (e.g., `2026-12-28T10:15:32.120Z`).
- **Correlation:** Every response includes `X-Request-ID: req_<hex>`. Clients may pass a validated request ID or the server generates one.
- **Pagination:** Cursor-based for high-volume lists (`events`, `sessions`, `capsules`). Query params: `limit` (default `50`, max `200`), `cursor` (opaque base64 token). Response envelope:
  ```json
  { "items": [], "next_cursor": null, "has_more": false }
  ```
- **Error Envelope (all 4xx/5xx):**
  ```json
  {
    "error": {
      "code": "INVALID_EVENT_BATCH",
      "message": "One or more events failed validation.",
      "request_id": "req_0194...",
      "details": [{ "index": 0, "field": "event_type", "reason": "unsupported_event_type" }]
    }
  }
  ```
- **Resource disclosure policy:** Access to another workspace's resource returns **`404 NOT_FOUND`** (never confirming resource existence), while valid membership lacking a specific action permission returns `403 FORBIDDEN`.

## 2. Authentication Mechanisms

- **User Auth (Dashboard):** `HttpOnly`, `SameSite=Lax`, `Secure` (prod) cookie `reprodeck_session` backed by `user_sessions` (opaque random token, stored as `HMAC-SHA256` hash). State-changing requests verify `Origin` matches `DASHBOARD_ORIGIN` (CSRF defense).
- **SDK Auth (Ingestion only):** `Authorization: Bearer rdk_<prefix>_<secret>`. Scoped to one project; write-only; returns `401` if sent to any dashboard endpoint.

## 3. Complete Endpoint Map

### Health (Phase 1)
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/v1/health/live` | Public | Process liveness (`200 { "status": "ok" }`) |
| `GET /api/v1/health/ready` | Public | Checks PostgreSQL connectivity (`200` / `503`) |

### Authentication & Workspaces (Phase 2)
| Method & Path | Auth | Purpose |
|---|---|---|
| `POST /api/v1/auth/register` | Public (rate-limited) | Create account + default workspace + session cookie (`201`) |
| `POST /api/v1/auth/login` | Public (rate-limited) | Authenticate + set session cookie (`200`) |
| `POST /api/v1/auth/logout` | User | Revoke session + clear cookie (`204`) |
| `GET /api/v1/auth/me` | User | Return current user & workspace summary (`200`) |
| `GET /api/v1/workspaces` | User | List workspaces user belongs to |

### Projects & SDK Keys (Phase 2)
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/v1/projects` | User | List accessible projects (optional `?include_archived=true`) |
| `POST /api/v1/projects` | User | Create project (`name`, `environment`, `allowed_origins`, `retention_days`) (`201`) |
| `GET /api/v1/projects/{project_id}` | User | Get project details & setup status |
| `PATCH /api/v1/projects/{project_id}` | User | Rename, update `allowed_origins`/`retention_days`, archive/unarchive |
| `GET /api/v1/projects/{project_id}/sdk-keys` | User | List keys (**prefix, label, status, timestamps only** — never raw key) |
| `POST /api/v1/projects/{project_id}/sdk-keys` | User | Create SDK write key; returns `raw_key` **once** (`201`) |
| `POST /api/v1/projects/{project_id}/sdk-keys/{key_id}/rotate` | User | Revoke old key + issue replacement; returns new `raw_key` **once** (`201`) |
| `POST /api/v1/projects/{project_id}/sdk-keys/{key_id}/revoke` | User | Revoke SDK key immediately (`200`) |

### Event Ingestion & Sessions (Phase 3)
| Method & Path | Auth | Purpose |
|---|---|---|
| `POST /api/v1/ingest/events` | SDK key (rate-limited) | Validate envelope & each event individually; persist valid events idempotently (`200` / `202` / `422`) |
| `GET /api/v1/projects/{project_id}/sessions` | User | Paginated sessions list for a project |
| `GET /api/v1/sessions/{session_id}` | User | Session summary, environment metadata, capture-health warnings |
| `GET /api/v1/sessions/{session_id}/events` | User | Cursor-paginated ordered events (supports `?event_type=...&order=sequence|occurred_at&from=...&to=...`) |
| `DELETE /api/v1/sessions/{session_id}` | User | Delete session & raw events; marks linked capsules `session_deleted_at` (`204`) |

### Overview & Bug Capsules (Phase 5 & 6)
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/v1/overview` | User | Real metrics: 24h sessions, ingestion rejections, open capsules, top error types, inactive projects |
| `POST /api/v1/capsules` | User | Create Bug Capsule from session or time window (`201`) |
| `GET /api/v1/capsules` | User | Cursor-paginated list (filters: `project_id`, `environment`, `severity`, `status`, V1 `q`, `from`, `to`) |
| `GET /api/v1/capsules/{capsule_id}` | User | Capsule detail, snapshot context, completeness status, notes |
| `GET /api/v1/capsules/{capsule_id}/events` | User | Paginated events inside capsule window (or honest `session_unavailable` indicator) |
| `PATCH /api/v1/capsules/{capsule_id}` | User | Update title, summary, severity, status (validated transition), tags, `ticket_ref` |
| `DELETE /api/v1/capsules/{capsule_id}` | User | Delete capsule + notes (`204`) |
| `POST /api/v1/capsules/{capsule_id}/notes` | User | Add investigation note (`note_type`: `observation` \| `hypothesis` \| `resolution`) (`201`) |

### V1 Share Links & Saved Filters (Phase 6b)
| Method & Path | Auth | Purpose |
|---|---|---|
| `POST /api/v1/capsules/{capsule_id}/share-links` | User | Mint authenticated internal share token (returns URL once) |
| `DELETE /api/v1/capsules/{capsule_id}/share-links/{link_id}` | User | Revoke share link |
| `GET /api/v1/shared/capsules/{token}` | User (workspace member) | View capsule via protected internal link |

### Advanced Replay (Phase 9)
| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/v1/capsules/{capsule_id}/replay-plan` | User | Get/derive editable replay plan for supported actions |
| `PUT /api/v1/capsules/{capsule_id}/replay-plan` | User | Save edited replay plan (allowlisted target URL required) |
| `POST /api/v1/capsules/{capsule_id}/replay-runs` | User | Enqueue/start isolated Playwright replay attempt |
| `GET /api/v1/replay-runs/{run_id}` | User | Poll step-by-step replay outcome & evidence metadata |
| `GET /api/v1/capsules/{capsule_id}/export/playwright` | User | Download editable starter `.spec.ts` file |

## 4. Ingestion Request & Response Specification

### Request Limits (Enforced Server-Side)
- Max raw request body: **256 KiB** (SDK keepalive flushes stay ≤ **64 KiB**).
- Max events per batch: **50**.
- Max single event `data` JSON size: **16 KiB** after serialization.
- Max message length: **2,048 chars**; max stack length: **8,192 chars** (truncated with `stack_truncated: true` marker).

### Request Example (`POST /api/v1/ingest/events`)
```json
{
  "session_id": "ses_01JH3Z9X7B2M4K8N5P1Q6R0S2T",
  "sdk_version": "0.1.0",
  "environment": "staging",
  "dropped_events_count": 0,
  "client_context": {
    "browser_family": "Chrome",
    "os_family": "Windows",
    "viewport": "1440x900"
  },
  "events": [
    {
      "event_id": "evt_01JH3Z9X7B2M4K8N5P1Q6R0S2U",
      "sequence_no": 1,
      "event_type": "network.completed",
      "occurred_at": "2026-12-28T10:15:32.120Z",
      "payload_version": 1,
      "data": {
        "method": "POST",
        "url": "/api/cart/coupon",
        "status": 500,
        "duration_ms": 842,
        "request_id": "req_8f2a9c"
      }
    }
  ]
}
```

### Partial-Batch Response Example (`200 OK`)
```json
{
  "batch_id": "bat_2f6d0e1a...",
  "accepted": 2,
  "duplicates": 1,
  "rejected": 1,
  "warnings": [],
  "errors": [
    { "index": 3, "event_id": "evt_bad", "field": "event_type", "reason": "unsupported_event_type" }
  ],
  "server_received_at": "2026-12-28T10:15:32.350Z"
}
```

HTTP status summary for `/ingest/events`:
- `200 OK` — Envelope valid; at least one event accepted/duplicate (inspect `rejected` / `errors` for partial failures).
- `401 Unauthorized` — Missing, invalid, or revoked SDK write key (SDK stops retrying).
- `413 Payload Too Large` — Raw body exceeds 256 KiB.
- `422 Unprocessable Entity` — Envelope invalid or **all** events rejected (`code: "INVALID_EVENT_BATCH"`).
- `429 Too Many Requests` — Rate limit hit (includes `Retry-After`).
- `503 Service Unavailable` — Database unavailable; **nothing acknowledged** (SDK retries with backoff).
