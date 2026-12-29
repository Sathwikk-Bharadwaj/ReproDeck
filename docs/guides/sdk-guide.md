# Browser SDK Integration Guide (`@reprodeck/browser`)

## Installation (Workspace / Package)

```ts
import { ReproDeck } from "@reprodeck/browser";

const repro = new ReproDeck({
  projectKey: "rdk_your_prefix_your_secret", // write-only key from Project -> SDK Keys
  endpoint: "http://127.0.0.1:8000",
  environment: "staging",
  debug: false,
  capture: {
    pageViews: true,
    routeChanges: true,
    clicks: false, // opt-in only via clickSelectors
    clickSelectors: ["[data-repro-id]"],
    consoleErrors: true,
    windowErrors: true,
    promiseRejections: true,
    networkMetadata: true,
  },
  privacy: {
    maskAllInputs: true,
    blockSelectors: ["[data-private]", ".sensitive", "input[type='password']"],
    captureText: false,
    stripQueryParams: true,
    stripFragments: true,
  },
});

repro.start();
```

## Supported Event Types (Schema v1)

| Event Type | Captured Fields | Excluded by Default |
|---|---|---|
| `page.view` | normalized `route`, `referrer_category` | query strings, fragments |
| `route.change` | `from_route`, `to_route`, `trigger` | query strings, fragments |
| `interaction.click` | allowlisted `selector`, `element_id`, `tag_name`, `route` | input values, arbitrary text, blocked containers |
| `console.error` | `error_type`, redacted `message`, truncated `stack_summary` | arbitrary non-Error objects |
| `window.error` | `error_type`, redacted `message`, `filename_origin`, line/col | query/fragment in filenames |
| `promise.rejection` | `error_type`, redacted `message`, stack summary | blind object serialization |
| `network.completed` | `method`, redacted `url`, `status`, `duration_ms`, safe `X-Request-ID`, `transport` | request/response headers, cookies, bodies |

## Lifecycle Methods
- `repro.start()` — Attaches collectors & flush timer (idempotent).
- `repro.identifySession()` — Returns current per-tab `ses_...` ID.
- `await repro.flush()` — Flushes queued events immediately.
- `await repro.shutdown()` — Restores patched globals (`fetch`, `XHR`, `console.error`, `history`), removes listeners, stops timer, and performs a best-effort flush.

## Transport & Resilience
- Captures unwrapped `globalThis.fetch` before patching and skips `/api/v1/ingest/` URLs (prevents self-recursion).
- Uses `fetch(..., { keepalive: true })` chunked at `<= 60 KiB` (safely under browsers' `64 KiB` keepalive cap; see [ADR-0006](../decisions/0006-sdk-transport-keepalive.md)).
- Bounded queue (default `200` events); drops oldest events when full and reports `dropped_events_count` so ReproDeck surfaces `Partial` capture honesty.
- Retries transient failures (`429`, `5xx`, network error) with exponential backoff + jitter up to `maxRetries` (default `3`). Permanent failures (`401`/`403` disable further sends; `400`/`413`/`422` drop immediately).
