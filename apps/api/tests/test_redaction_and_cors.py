"""Unit tests for defense-in-depth redaction, truncation, and DualCORSMiddleware."""

import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.services.redaction import MAX_STACK_LENGTH, redact_text, redact_url

REPO_ROOT = Path(__file__).resolve().parents[3]
SENSITIVE_FIXTURE = REPO_ROOT / "tests" / "fixtures" / "sensitive-redaction-cases.json"


def test_url_redaction_matches_shared_fixtures() -> None:
    data = json.loads(SENSITIVE_FIXTURE.read_text(encoding="utf-8"))
    for case in data["url_redaction"]:
        cleaned, was_redacted = redact_url(case["input"])
        assert cleaned == case["expected"]
        assert was_redacted is True

    # Credentials in URL userinfo stripped cleanly too
    cleaned_creds, flagged = redact_url("https://user:secret@example.com/api/items?a=1")
    assert cleaned_creds == "https://example.com/api/items"
    assert flagged is True


def test_message_redaction_and_stack_truncation() -> None:
    data = json.loads(SENSITIVE_FIXTURE.read_text(encoding="utf-8"))
    for case in data["message_redaction"]:
        cleaned, was_redacted, truncated = redact_text(case["input"])
        assert was_redacted is True
        assert truncated is False
        for forbidden in case["must_not_contain"]:
            assert forbidden not in cleaned

    huge_stack = "Error: boom\n" + ("    at fn (/app.js:1:1)\n" * 500)
    short, _, was_truncated = redact_text(huge_stack, max_length=MAX_STACK_LENGTH)
    assert len(short) == MAX_STACK_LENGTH
    assert was_truncated is True


def test_dual_cors_separates_ingest_from_dashboard() -> None:
    settings = Settings(app_env="test", dashboard_origin="http://localhost:5173")
    with TestClient(create_app(settings)) as client:
        # Preflight to ingest from third-party origin: allowed, credentials OMITTED
        ingest_opt = client.options(
            "/api/v1/ingest/events",
            headers={
                "Origin": "http://localhost:5174",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )
        assert ingest_opt.status_code == 204
        assert ingest_opt.headers["Access-Control-Allow-Origin"] == "http://localhost:5174"
        assert "Access-Control-Allow-Credentials" not in ingest_opt.headers

        # Preflight to dashboard from untrusted origin: DENIED
        bad_dash_opt = client.options(
            "/api/v1/projects",
            headers={
                "Origin": "https://evil.example",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert bad_dash_opt.status_code == 403
        assert "Access-Control-Allow-Origin" not in bad_dash_opt.headers

        # Preflight to dashboard from DASHBOARD_ORIGIN: allowed WITH credentials
        ok_dash_opt = client.options(
            "/api/v1/projects",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert ok_dash_opt.status_code == 204
        assert ok_dash_opt.headers["Access-Control-Allow-Origin"] == "http://localhost:5173"
        assert ok_dash_opt.headers["Access-Control-Allow-Credentials"] == "true"
