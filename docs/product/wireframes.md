# Screens, Wireframes & Visual Design Specification

All screens follow a **dark, restrained developer-tool aesthetic**: crisp typography, one primary accent color, distinct semantic colors for status/severity, and **icon + label** identifiers (never color alone). No decorative filler charts or non-functional buttons.

## 1. Visual Design Tokens (Target for Phase 5)

| Token | Value | Usage |
|---|---|---|
| `--bg-canvas` | `#0B0E14` | Primary app background |
| `--bg-surface` | `#111620` | Cards, panels, sidebar |
| `--bg-elevated` | `#171E2B` | Modals, drawers, hover rows |
| `--border-subtle` | `#232C3D` | Dividers, table lines, card borders |
| `--text-primary` | `#E6EDF7` | Headings, primary data |
| `--text-secondary` | `#94A3B8` | Labels, metadata, timestamps |
| `--text-muted` | `#64748B` | Subtle hints, disabled text |
| `--accent-primary` | `#3B82F6` | Primary CTAs, active nav, selected row border |
| `--status-error` | `#EF4444` | `console.error`, `window.error`, `5xx`, critical |
| `--status-warning` | `#F59E0B` | `4xx`, partial capture, sequence gap, estimated timestamp |
| `--status-success` | `#10B981` | `2xx`, resolved, connected SDK |
| `--status-info` | `#38BDF8` | Navigation, route changes, investigating |
| Font (UI / Mono) | `Inter` / `JetBrains Mono` (system fallbacks) | UI prose / IDs, routes, timestamps, JSON metadata |

### Event Type Badges (Icon + Label + Color)
- `page.view` — Document/eye icon · `PAGE` · neutral/info
- `route.change` — Arrow-right icon · `ROUTE` · info
- `interaction.click` — Pointer icon · `CLICK` · slate/accent
- `console.error` — Terminal-X icon · `CONSOLE` · error
- `window.error` — Alert-octagon icon · `WINDOW` · error
- `promise.rejection` — Zap-off icon · `PROMISE` · error
- `network.completed` — Globe/network icon · `NET 200` (success) / `NET 4xx` (warning) / `NET 5xx` (error)

## 2. Navigation Shell

```text
+----------------+------------------------------------------------------------+
| [RD] ReproDeck | Topbar: Project switcher | Env badge | User menu / Logout  |
|                +------------------------------------------------------------+
| * Overview     |                                                            |
| * Projects     |                                                            |
| * Sessions     |                    Main Content Area                       |
| * Bug Capsules |                                                            |
| * Settings     |                                                            |
|                |                                                            |
| Workspace name |                                                            |
+----------------+------------------------------------------------------------+
```

Responsive rule: Below `1024px`, sidebar collapses to a keyboard-accessible slide-over drawer.

## 3. Core Screen Wireframes

### 3.1 Auth (`/login`, `/register`)
Centered dark card with email/password inputs, inline validation errors, rate-limit feedback, and clear toggle between Sign In / Create Account.

### 3.2 Overview Dashboard (`/`)
Answers three immediate questions: *Is the SDK connected? Are events arriving? What needs attention?*

```text
+------------------+ +------------------+ +------------------+ +------------------+
| Sessions (24h)   | | Ingest Errors    | | Open Capsules    | | Active Projects  |
| 14               | | 2 rejected       | | 3 (1 high)       | | 1 of 2 sending   |
+------------------+ +------------------+ +------------------+ +------------------+

+---------------------------------------+ +---------------------------------------+
| Recent Bug Capsules                   | | Projects Health / No Recent Events    |
| [HIGH] Cart total wrong   open   2m   | | checkout-staging   connected   1m ago |
| [MED]  Coupon spin lock   inv.   1h   | | docs-local         no events yet      |
+---------------------------------------+ +---------------------------------------+

+---------------------------------------------------------------------------------+
| Top Error Types (Last 24h) — tabular counts, clickable to Sessions              |
| TypeError (console.error)    | 6 occurrences | POST /api/cart/coupon (500) | 6 |
+---------------------------------------------------------------------------------+
```

### 3.3 Projects & SDK Setup (`/projects`, `/projects/:id`)
- List/grid of projects with environment badge, last event timestamp, active/archived state, and `+ New Project` modal.
- Project detail tabs: **Setup** (copyable `@reprodeck/browser` snippet, integration check status, privacy defaults summary), **SDK Keys** (issue once-only modal, prefix list, rotate/revoke with confirm), **Configuration** (rename, allowed origins, retention days, archive).

### 3.4 Sessions Explorer (`/sessions`, `/sessions/:id`)
- Paginated table: Session Ref (`ses_...`), Project/Env, Started (relative + UTC tooltip), Duration, Route Summary, Event Count, Error Count, Completeness Badge (`Complete` / `Partial` / `Unknown`).
- Session Detail reuses the chronological vertical timeline + `Create Bug Capsule` action (with optional time-range selection).

### 3.5 Bug Capsules List (`/capsules`)
- Filter bar (V1 extends with full-text search & saved filters): Project, Environment, Severity, Status, Date range.
- Paginated table: Severity badge, Title, Status chip, Project/Env, Completeness badge, Creator, Updated.

### 3.6 Bug Capsule Detail (`/capsules/:id`) — Core Product Experience

```text
+---------------------------------------------------------------------------------+
| <- Capsules | Cart total incorrect after coupon                                 |
| [HIGH] [INVESTIGATING v] [staging] [PARTIAL CAPTURE !] | Share* | Replay** | .. |
+---------------------+-----------------------------------+-----------------------+
| TIMELINE (Events)   | EVENT DETAIL PANEL                | CONTEXT SUMMARY       |
| Filter: [All v]     |                                   |                       |
| [Jump to error]     | [NET 500] network.completed       | Session: ses_01J...   |
|                     | Time: 10:15:32.120Z (+12.1s)      | Window: 10:15:20-38Z  |
| 1. [PAGE] /checkout | Route: /checkout                  | Browser: Chrome 14x   |
| 2. [CLICK] add-cart |                                   | OS: Windows 11        |
| 3. [NET 200] items  | Method:      POST                 | Viewport: 1440x900    |
| 4. [CLICK] coupon   | URL:         /api/cart/coupon     | SDK: v0.1.0           |
| 5.>[NET 500] coupon | Status:      500                  |                       |
|  ! Gap: seq 6 miss  | Duration:    842 ms               | Capture Health        |
| 6. [CONSOLE] TypeEr | Request ID:  req_8f2a... (copy)   | Status: PARTIAL       |
|                     |                                   | - 1 seq gap detected  |
|                     | Privacy note: Headers, cookies &  | - bodies excluded     |
|                     | request/response bodies excluded. |                       |
|                     |                                   | Investigation Notes   |
|                     | Raw sanitized JSON (collapsible)  | [Evidence vs Hypoth.] |
|                     |                                   | + Add note            |
+---------------------+-----------------------------------+-----------------------+
```
*\*Share button lands in V1 (Phase 6b).*  
*\*\*Replay tab/button lands in Phase 9 (never rendered as a dead placeholder in earlier phases).*

Responsive rule: Below `1280px`, Context Summary collapses into a tab/drawer (`Timeline | Detail | Context & Notes`) so the timeline stays readable.

### 3.7 Settings (`/settings`)
Workspace details, default privacy notice, data retention summary, session/account info, and link to per-project SDK keys.

## 4. Mandatory Non-Ideal States (Every View)
1. **Loading:** Subtle skeleton rows matching final layout geometry.
2. **Empty:** Actionable explanation + primary next step (e.g., *"No events received yet — copy the SDK snippet and trigger a test event"*).
3. **Error:** Inline/panel error with actionable message and `request_id` for debugging.
4. **Partial / Degraded:** Explicit yellow banner when capture completeness is `Partial` or `Unknown`, when timestamps are `estimated`, when error stacks are `truncated`, or when a capsule's underlying session has been deleted/expired.
