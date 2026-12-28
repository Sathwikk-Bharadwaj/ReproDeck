# Threat Model, Privacy Policy & Release Checklist

## 1. Protected Assets

1. User credentials (`users.password_hash`) and dashboard session tokens (`user_sessions.token_hash`).
2. SDK write keys (scoped ingestion credentials, stored hashed as `sdk_keys.key_hash`).
3. Captured customer/developer event metadata (must remain workspace-isolated).
4. Host-application user privacy (passwords, payment fields, cookies, storage, headers, tokens, query params, request/response bodies).
5. ReproDeck server infrastructure and internal networks (especially against SSRF from Phase 9 replay workers).

## 2. Trust Boundaries

1. **TB1 (Host Browser → Ingestion API):** Completely untrusted payload origin; public write-key credential only.
2. **TB2 (Developer Browser → Dashboard API):** Authenticated user browser; untrusted request parameters; cookie CSRF surface.
3. **TB3 (API → PostgreSQL):** Internal database boundary; SQL injection & unintended cascade risk.
4. **TB4 (Replay Worker → Target Test App, Phase 9):** High-risk egress boundary capable of arbitrary outbound requests if unguarded.

## 3. Threats & Concrete Mitigations

| ID | Threat | Vector | Mitigation | Verification |
|---|---|---|---|---|
| T-01 | Stolen SDK write key | Exposed in public JS bundle or logs | Write-only scope (cannot read data or change settings); per-project rate limit; instant revocation & rotation; stored as `HMAC-SHA256` hash + prefix only; audit-logged | Integration test: write key rejected on `GET /projects`; revoked key returns `401` |
| T-02 | Cross-project / IDOR data access | User swaps `project_id`, `session_id`, or `capsule_id` | Every repository query filters by verified workspace membership; return `404` on foreign workspace resources; client `session_id`/`event_id` scoped by `project_id` | Integration tests attempting cross-workspace read/write/delete & event ID collision |
| T-03 | Malicious oversized / flooding batch | Huge JSON body, thousands of events, deeply nested objects | 256 KiB body cap, 50 events/batch, 16 KiB event `data` cap, rate limiter (`429`), strict `additionalProperties: false` schema validation | Tests for `413`, `422`, `429` |
| T-04 | Stored XSS via event payloads or notes | Attacker sends `<img src=x onerror=...>` in `console.error` or capsule note | React escapes text by default; **ban `dangerouslySetInnerHTML`** across dashboard; render untrusted event data strictly as inert plain text; validate URL schemes | Vitest + Playwright XSS tests with `tests/fixtures/sensitive-redaction-cases.json` |
| T-05 | Sensitive data leakage | Password input, token in query string, email/JWT in error message, request headers/bodies | Double defense-in-depth: SDK default-deny capture + masking + URL strip **and** server-side forbidden-key rejection + secret pattern redaction + length/stack truncation | SDK unit tests + backend ingestion tests + E2E check |
| T-06 | CSRF on cookie-authenticated API | Malicious site triggers state-changing request with user cookie | `SameSite=Lax`, `HttpOnly`, `Secure` (prod) + strict `Origin` header validation on `POST`/`PATCH`/`PUT`/`DELETE` dashboard routes + dedicated CORS policy | Auth test rejecting mismatched `Origin` |
| T-07 | Credential stuffing / brute force | Automated login/register attempts | `Argon2id` slow password hashing + rate limiting on `/auth/login` and `/auth/register` | Rate-limit tests verifying `429` |
| T-08 | SQL injection | Crafted filter/search/cursor strings | SQLAlchemy parameterized queries exclusively; explicit allowlists for sort columns (`sequence` / `occurred_at`); zero string-concatenated SQL | Code review + filter fuzz tests |
| T-09 | Replay worker SSRF / internal access (Phase 9) | Replay plan targets `http://169.254.169.254`, `http://postgres:5432`, or `302`-redirects to private IP | Isolated Docker network (`replay-net`); strict domain allowlist; resolve & block private/loopback/link-local/metadata IPs on **every request and redirect** (explicit single-host override only for `sample-app` demo); CPU/mem/timeout/concurrency caps; disposable browser contexts | Phase 9 negative SSRF + redirect tests |
| T-10 | Log leakage | Accidental logging of raw keys, cookies, passwords, or event payloads | Structured logging filter redacts `authorization`, `cookie`, `password`, `raw_key`, `token` fields; never log full event batch bodies | Log-output assertions in tests |

## 4. Data Retention & Deletion Policy

- Each project has a configurable `retention_days` (default: `30` days for dev/demo).
- Deleting a session immediately removes its `sessions` row and cascades to raw `events` (and `ingestion_batches`), while setting `capsules.session_id = NULL`, recording `session_deleted_at`, and preserving `original_session_ref` and `session_snapshot_json` so audit capsules remain honest and inspectable (`Session unavailable`).
- Deleting a capsule immediately removes the capsule and its notes/share links.
- Deletion behavior is **synchronous/immediate** in MVP (documented honestly; backups follow separate host retention).

## 5. Pre-Release Privacy Checklist (Book §19.6)

To be re-verified and signed off in Phase 7 (and before every release):

- [ ] Can any default-configured event collect a password, payment field, cookie, storage value, header, or request/response body?
- [ ] Can an attacker use an SDK write key to read or alter dashboard data?
- [ ] Can one workspace/project query, collide with, or modify another project's events, sessions, or capsules?
- [ ] Can arbitrary event data or capsule notes render as executable HTML or `javascript:` links?
- [ ] Can Phase 9 replay reach internal network services or cloud metadata endpoints?
- [ ] Are deletion and retention behaviors accurately implemented and documented in UI + docs?
- [ ] Are application logs free of secrets, tokens, passwords, and raw sensitive payloads?
