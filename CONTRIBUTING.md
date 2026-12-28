# Contributing to ReproDeck

ReproDeck is developed as a disciplined, phase-based software engineering project.

## Branch Strategy

Always work on short-lived branches off `main`:

- `feat/<topic>` — New features (e.g., `feat/project-creation`, `feat/event-ingestion`)
- `fix/<topic>` — Bug fixes (e.g., `fix/sdk-batch-retry`)
- `docs/<topic>` — Documentation and ADRs (e.g., `docs/phase-0-discovery`)
- `test/<topic>` — Automated test additions
- `chore/<topic>` — Tooling, CI, or dependency updates

## Commit Conventions

Use clear, imperative, conventional commit prefixes:

- `feat(api): add project creation endpoint`
- `fix(sdk): stop retrying on 401 invalid key`
- `test(ingest): cover duplicate event idempotency`
- `docs(adr): record opaque session auth decision`

Keep commits scoped to one logical change. Never commit secrets, `.env` files, credentials, or build artifacts.

## Issue Template

```markdown
Title: <concise imperative summary>

Problem:
<What user or engineering problem does this solve?>

Scope:
- <Specific change 1>
- <Specific change 2>

Acceptance criteria:
- <Testable normal case>
- <Testable invalid/boundary/failure case>
- <Automated tests cover changes>

Out of scope:
- <Explicitly excluded items>
```

## Pull Request Checklist

- [ ] Change solves the described issue without unrequested scope creep.
- [ ] Unit/integration/E2E tests are added and passing.
- [ ] Privacy, redaction, and workspace/project authorization rules are verified.
- [ ] Database migrations are reversible (or irreversibility is explicitly documented).
- [ ] API contracts, JSON schemas, and TypeScript types remain synchronized.
- [ ] Logs contain no secrets, passwords, tokens, or raw sensitive payloads.
- [ ] Documentation reflects the actual implemented behavior (never planned features as done).
- [ ] The author can explain every significant design decision clearly.
