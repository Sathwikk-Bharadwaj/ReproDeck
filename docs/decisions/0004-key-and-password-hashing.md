# ADR-0004: Separate Hashing Algorithms for Passwords vs SDK Write Keys

- **Date:** 2026-12-28
- **Status:** Accepted

## Context
Both user passwords and SDK write keys must never be stored in plaintext (§19.3). However, they have opposite entropy and request-frequency profiles.

## Decision
- **User passwords (low entropy, checked at login only):** Hash with **`Argon2id`** (`argon2-cffi`) using secure defaults.
- **SDK write keys & session tokens (high entropy ≥256-bit CSPRNG, checked on every request):** Format SDK keys as `rdk_<prefix>_<random>` and hash with **`HMAC-SHA256`** keyed with a server secret pepper (`KEY_HASH_PEPPER`), storing a short non-secret `key_prefix` for UI display and auditability. Return the raw key **exactly once** at creation/rotation.

## Alternatives Considered
- **`Argon2id` / `bcrypt` for SDK keys**: Rejected — 50–150ms CPU cost per ingestion batch creates a self-inflicted DoS vector and prevents O(1) indexed hash lookup.
- **Unsalted `SHA-256` alone**: Acceptable for 256-bit tokens, but `HMAC-SHA256` with a server pepper adds defense-in-depth if a database backup is leaked without environment secrets.

## Consequences
- Strong brute-force resistance for human passwords AND fast indexed O(1) authentication for ingestion batches and user sessions.
- Rotating `KEY_HASH_PEPPER` requires a migration/key-versioning plan (documented in deployment guide).
