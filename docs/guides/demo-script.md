# Five-Minute Demo Script (Book §27.2)

## Setup
```powershell
docker compose up -d --wait
$env:DATABASE_URL="postgresql+psycopg://reprodeck:reprodeck_dev_password@127.0.0.1:5433/reprodeck"
.\apps\api\.venv\Scripts\python.exe .\scripts\seed_demo.py --reset
```
Copy the printed one-time **SDK Write Key** if you want to record live events in `apps/sample-app`.

## Walkthrough
1. **The Problem:** Open `apps/sample-app` (`http://127.0.0.1:5174`), add the keyboard to the cart, and apply coupon `SAVE50` — it fails with HTTP `500` and a client `TypeError` (deterministic bug, zero external deps).
2. **Privacy Configuration:** Show the privacy decoys (`password` field, `data-private` container, decoy `Authorization` header, `?token=DECOY_URL_SECRET#card-4111`) and explain default-deny capture in `docs/guides/sdk-guide.md`.
3. **Overview & Sessions:** Sign into the Dashboard (`http://127.0.0.1:5173`) as `demo@reprodeck.local`. Show real 24h KPIs (`Open Capsules`, `Sessions`, `Top Error Types`) and `API + DB READY`.
4. **Bug Capsule Investigation:** Open **"Cart total incorrect after coupon SAVE50"**. Walk the 3-pane layout: chronological timeline (`#1`–`#6`), failed `POST /api/cart/coupon -> 500` with `req_cpn_500`, sanitized `TypeError`, Context Snapshot, and **Observation vs Hypothesis** notes.
5. **Security & Verification:** Mention live Playwright E2E (`acceptance.spec.ts`), zero leaked secrets, cross-workspace IDOR `404`, and `verify_backup_restore.ps1`.
6. **Next Milestone:** Introduce **Phase 9 — Controlled Playwright Replay** (isolated worker, SSRF guards, divergence report — explicitly *not* deterministic original-runtime replay).
