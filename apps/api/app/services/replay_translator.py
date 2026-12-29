"""Translate capsule events into safe replay plans and starter Playwright .spec.ts files."""

import json
import re
from typing import Any
from urllib.parse import urlsplit

from app.models.capsule import Capsule
from app.models.replay import REPLAY_HONEST_NOTICE, ReplayPlan
from app.models.telemetry import Event

MAX_REPLAY_STEPS = 25
_SENSITIVE_SELECTOR_RE = re.compile(
    r"(password|passwd|data-private|sensitive|credit|card|cvv|ssn|token|secret|auth)",
    re.IGNORECASE,
)


def _strip_path(raw: str | None) -> str:
    if not raw:
        return "/"
    parsed = urlsplit(raw)
    path = parsed.path if parsed.path else "/"
    if not path.startswith("/") or path.startswith("//"):
        return "/"
    return path[:240]


def _extract_selector(data: dict[str, Any]) -> str | None:
    for key in ("selector", "target_selector", "element_selector"):
        val = data.get(key)
        if isinstance(val, str) and val.strip():
            sel = val.strip()[:200]
            if not _SENSITIVE_SELECTOR_RE.search(sel):
                return sel
    return None


def _extract_expected_error(events: list[Event]) -> str | None:
    for ev in events:
        if ev.event_type in {"window.error", "promise.rejection", "console.error"}:
            msg = ev.data_json.get("message")
            if isinstance(msg, str) and msg.strip():
                return msg.strip()[:200]
        if ev.event_type == "network.completed":
            status_code = ev.data_json.get("status_code") or ev.data_json.get("status")
            if isinstance(status_code, int) and status_code >= 500:
                path = ev.data_json.get("path") or ev.data_json.get("url") or ""
                return f"HTTP {status_code} {str(path).strip()}"[:200]
    return None


def derive_replay_draft(
    *,
    events: list[Event],
    default_origin: str,
) -> tuple[str, list[str], list[dict[str, Any]], str | None]:
    """Build a safe, editable replay plan draft strictly from navigate and click events."""
    parsed = urlsplit(default_origin)
    scheme = parsed.scheme if parsed.scheme in {"http", "https"} else "http"
    host = (parsed.hostname or "127.0.0.1").lower()
    base_url = f"{scheme}://{parsed.netloc}" if parsed.netloc else f"{scheme}://{host}"
    allowed_hosts = [host]

    steps: list[dict[str, Any]] = []
    last_nav: str | None = None
    for ev in events:
        if len(steps) >= MAX_REPLAY_STEPS:
            break
        if ev.event_type in {"page.view", "route.change"}:
            path = _strip_path(ev.route or str(ev.data_json.get("path") or "/"))
            if path == last_nav:
                continue
            last_nav = path
            steps.append(
                {
                    "step_no": len(steps) + 1,
                    "action": "navigate",
                    "target": path,
                    "source_event_seq": ev.sequence_no,
                    "note": f"Derived from {ev.event_type} #{ev.sequence_no}",
                }
            )
        elif ev.event_type == "interaction.click":
            selector = _extract_selector(ev.data_json)
            if selector:
                steps.append(
                    {
                        "step_no": len(steps) + 1,
                        "action": "click",
                        "target": selector,
                        "source_event_seq": ev.sequence_no,
                        "note": f"Derived from interaction.click #{ev.sequence_no}",
                    }
                )

    if not steps:
        steps.append(
            {
                "step_no": 1,
                "action": "navigate",
                "target": "/",
                "source_event_seq": None,
                "note": "Default entry route — edit steps before running replay.",
            }
        )

    expected_sig = _extract_expected_error(events)
    return base_url, allowed_hosts, steps, expected_sig


def _safe_comment(value: str) -> str:
    return value.replace("*/", "* /").replace("\r", " ").replace("\n", " ")[:180]


def _ts_str(value: str) -> str:
    """Safely encode arbitrary text as a double-quoted TS string literal."""
    return json.dumps(value, ensure_ascii=False)


def build_playwright_spec(
    *,
    capsule: Capsule,
    plan: ReplayPlan | None,
    base_url: str,
    steps: list[dict[str, Any]],
    expected_error_signature: str | None,
) -> str:
    """Generate a starter Playwright TypeScript spec with proper escaping and honest caveats."""
    title = _safe_comment(capsule.title)
    ref = _safe_comment(capsule.original_session_ref)
    effective_base = plan.base_url if plan is not None else base_url
    effective_sig = plan.expected_error_signature if plan is not None else expected_error_signature

    lines = [
        f"// ReproDeck starter Playwright test for Bug Capsule: {title}",
        f"// Original session ref: {ref}",
        f"// NOTICE: {REPLAY_HONEST_NOTICE}",
        "// Raw form inputs, passwords, cookies, and auth headers are NEVER captured by ReproDeck.",
        "// TODO: Replace any missing test setup / form values before adding this to CI.",
        "",
        'import { expect, test } from "@playwright/test";',
        "",
        f"test({_ts_str(f'ReproDeck: {capsule.title[:100]}')}, async ({{ page }}) => {{",
        "  const observedErrors: string[] = [];",
        '  page.on("pageerror", (err) => observedErrors.push(err.message));',
        '  page.on("console", (msg) => {',
        '    if (msg.type() === "error") observedErrors.push(msg.text());',
        "  });",
        '  page.on("response", (res) => {',
        "    if (res.status() >= 500) observedErrors.push(`HTTP ${res.status()} ${res.url()}`);",
        "  });",
        "",
        f"  const baseUrl = process.env.REPRODECK_TARGET_BASE_URL ?? {_ts_str(effective_base)};",
    ]

    for step in steps:
        action = str(step.get("action", ""))
        target = str(step.get("target", ""))
        note = step.get("note")
        if isinstance(note, str) and note.strip():
            lines.append(f"  // {_safe_comment(note)}")
        if action == "navigate":
            lines.append(f"  await page.goto(`${{baseUrl}}${{{_ts_str(target)}}}`);")
        elif action == "click":
            lines.append(f"  await page.locator({_ts_str(target)}).first().click();")

    lines.append("")
    if effective_sig:
        lines.append(f"  // Recorded expected signal: {_safe_comment(effective_sig)}")
        lines.append(f"  expect(observedErrors.join('\\n')).toContain({_ts_str(effective_sig)});")
    else:
        lines.append("  // Review observedErrors and add the regression assertion for this bug.")
        lines.append("  expect(observedErrors).toBeDefined();")

    lines.append("});")
    lines.append("")
    return "\n".join(lines)
