# ADR-0006: Browser SDK Lifecycle Transport (`fetch` with `keepalive`)

- **Date:** 2026-12-28
- **Status:** Accepted

## Context
Book §14.3 authenticates ingestion with `Authorization: Bearer <project-write-key>`, while §15.5 mentions `sendBeacon` or `keepalive` fetch during page unload. However, the browser `navigator.sendBeacon()` API **cannot set custom `Authorization` headers**.

## Decision
- Use **`fetch(endpoint, { method: "POST", headers: { Authorization: "Bearer ...", "Content-Type": "application/json" }, body, keepalive: true })`** for normal flushes and `pagehide` / `visibilitychange` lifecycle flushes (respecting browsers' **64 KiB** `keepalive` payload limit by chunking flush batches).
- **Do not** pass the write key in a URL query string (leaks to proxy/server logs).
- Do not implement a separate headerless `sendBeacon` endpoint in MVP; document the platform constraint honestly and revisit only if real-world unload loss measurements justify a body-key endpoint.

## Alternatives Considered
- **Write key in query parameter with `sendBeacon`**: Rejected — violates data-minimization and URL logging hygiene.
- **Cookie-based auth for ingestion**: Rejected — breaks cross-origin public SDK usage and reintroduces CSRF considerations.

## Consequences
- Single consistent authentication contract (`Authorization: Bearer`) across all ingestion clients.
- Reliable unload flushing on modern browsers within the 64 KiB keepalive cap.
