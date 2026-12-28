# ADR-0002: Opaque Server-Side Dashboard Sessions

- **Date:** 2026-12-28
- **Status:** Accepted

## Context
The dashboard requires secure authentication supporting immediate logout revocation without adding Redis. Book §19.3 recommends secure `HttpOnly`, `SameSite` cookies or a carefully designed token strategy.

## Decision
Use **opaque random session tokens** stored as `HMAC-SHA256` hashes in PostgreSQL (`user_sessions`), delivered in an `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookie (`reprodeck_session`). Protect state-changing dashboard endpoints (`POST`/`PATCH`/`PUT`/`DELETE`) with strict `Origin` header validation matching `DASHBOARD_ORIGIN` and a dedicated dashboard CORS policy.

## Alternatives Considered
- **JWT in `localStorage`**: Rejected — exposed to XSS exfiltration and cannot be revoked immediately without a server blocklist.
- **Short-lived JWT + rotating refresh cookies**: Rejected — adds key rotation, refresh race conditions, and complexity with no benefit while PostgreSQL is already in the request path.

## Consequences
- Instant server-side revocation on logout and compromised-session cleanup.
- One indexed O(1) lookup per authenticated dashboard request (negligible in MVP).
- Requires separate CORS policies for dashboard routes (`credentials: true`) vs ingestion routes (`credentials: false`).
