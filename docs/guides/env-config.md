# Environment Configuration Guide

Copy `.env.example` to `.env` for local development. **Never commit `.env` or real secrets.**

| Variable | Default (dev) | Notes |
|---|---|---|
| `APP_ENV` | `development` | `staging`/`production` enforce non-default secrets & strict cookie checks |
| `KEY_HASH_PEPPER` | dev placeholder | **MUST** be ≥32 CSPRNG chars in `staging`/`production` (API refuses to boot otherwise) |
| `SESSION_COOKIE_NAME` | `reprodeck_session` | `HttpOnly`, `SameSite=Lax` cookie |
| `SESSION_COOKIE_SECURE` | `false` | **MUST** be `true` in `production` (HTTPS) |
| `SESSION_TTL_HOURS` | `168` | 7 days |
| `DASHBOARD_ORIGIN` | `http://localhost:5173` | Strict origin allowed for dashboard CORS (`credentials: true`) and CSRF check |
| `POSTGRES_PORT` | `5432` | Override (e.g. `5433`) if host port `5432` is already in use |
| `DATABASE_URL` | `postgresql+psycopg://...` | SQLAlchemy + psycopg v3 DSN |
| `INGEST_MAX_BODY_BYTES` | `262144` | 256 KiB hard raw body cap (`413`) |
| `INGEST_MAX_EVENTS_PER_BATCH` | `50` | Max events accepted per POST |
| `INGEST_MAX_EVENT_DATA_BYTES` | `16384` | 16 KiB cap per event `data` object |
| `VITE_API_BASE_URL` | `http://localhost:8000` | Public client config baked into dashboard build (never put secrets in `VITE_*`) |

> **Windows IPv4 note:** Prefer consistent `http://127.0.0.1` across `DASHBOARD_ORIGIN`, `VITE_API_BASE_URL`, and `allowed_origins` when binding local dev servers to `127.0.0.1`. `localhost` and `127.0.0.1` are treated as distinct origins for CORS and cookies.
