# ADR-0001: Modular Monolith Starting Architecture

- **Date:** 2026-12-28
- **Status:** Accepted

## Context
ReproDeck comprises a developer dashboard, ingestion API, query/capsule API, PostgreSQL database, browser SDK, and (later) an isolated Playwright replay worker. Building microservices, Kafka, Redis, or Celery from day one would multiply deployment complexity, failure modes, and debugging overhead before real load exists.

## Decision
Build the backend as a **modular monolith** in one FastAPI application (`apps/api`) backed by one PostgreSQL database, with strict internal module separation (`api/v1` → `services` → `repositories` → `models`). Defer Redis, durable queues, object storage, and OpenTelemetry tracing until measured requirements justify them. Isolate **only** the Phase 9 Playwright replay worker in a separate container because browser automation carries distinct security (SSRF) and resource (CPU/memory) blast radius.

## Alternatives Considered
- **Microservices from day one** (separate auth, ingest, query, capsule services): Rejected — premature operational overhead for a small team/MVP.
- **Serverless functions**: Rejected — harder local reproducibility with stateful Postgres migrations and E2E testing.

## Consequences
- Faster development, simpler transactions (e.g., atomic event insert + session update), single CI/test harness, straightforward interview defensibility.
- Requires discipline to keep internal module boundaries clean so ingestion or rate limiting can be extracted later if throughput grows 10x+.
