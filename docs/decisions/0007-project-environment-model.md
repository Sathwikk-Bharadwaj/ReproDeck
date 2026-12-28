# ADR-0007: One Environment Label per Project

- **Date:** 2026-12-28
- **Status:** Accepted

## Context
Book §5.1 and §13.1 associate an `environment` label with each `Project`, while the SDK API (§15.3) also accepts an `environment` parameter. Ambiguity arises if an SDK configured with `environment: "production"` sends events using a key issued for a `staging` project.

## Decision
Model **one environment label per Project** (`local` | `development` | `test` | `staging` | `production`), keeping projects cleanly isolated (e.g., `Checkout App (Staging)` vs `Checkout App (Prod)` with separate keys and retention rules). During ingestion, store `reported_environment` on the session; if it differs from `project.environment`, **accept valid events** (do not drop evidence during a misconfigured incident) and attach an explicit `environment_mismatch` capture warning returned in the response and surfaced in the dashboard.

## Alternatives Considered
- **Multi-environment single project**: Rejected for MVP — blurs key scoping, retention defaults, and allowed origins.
- **Hard-reject mismatched environment**: Rejected — silently discarding real bug evidence during a configuration typo undermines the product's core value.

## Consequences
- Simple, unambiguous isolation of keys, origins, and retention per environment.
- Honest mismatch warnings make misconfiguration immediately visible instead of silently hidden.
