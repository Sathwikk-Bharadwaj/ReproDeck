"""Tests for unified error envelope, config safety checks, and log secret redaction."""

import json
import logging

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.core.errors import AppError
from app.core.logging import JsonLogFormatter, redact_mapping
from app.main import create_app


def test_404_uses_standard_error_envelope() -> None:
    app = create_app(Settings(app_env="test", log_level="WARNING"))
    with TestClient(app) as client:
        resp = client.get("/api/v1/does-not-exist")
    assert resp.status_code == 404
    body = resp.json()
    assert body["error"]["code"] == "NOT_FOUND"
    assert body["error"]["request_id"] == resp.headers["X-Request-ID"]
    assert body["error"]["details"] == []


def test_app_error_and_unexpected_exception_never_leak_tracebacks() -> None:
    app = create_app(Settings(app_env="test", log_level="CRITICAL"))

    @app.get("/_test/app-error")
    def raise_app_error() -> None:
        raise AppError(
            status_code=422,
            code="INVALID_EVENT_BATCH",
            message="One or more events failed validation.",
            details=[{"index": 0, "field": "event_type"}],
        )

    @app.get("/_test/boom")
    def raise_boom() -> None:
        raise RuntimeError("secret-db-password-must-not-leak")

    with TestClient(app, raise_server_exceptions=False) as client:
        r1 = client.get("/_test/app-error")
        assert r1.status_code == 422
        assert r1.json()["error"]["code"] == "INVALID_EVENT_BATCH"
        assert r1.json()["error"]["details"] == [{"index": 0, "field": "event_type"}]

        r2 = client.get("/_test/boom")
        assert r2.status_code == 500
        assert r2.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"
        assert "secret-db-password" not in r2.text
        assert "Traceback" not in r2.text


def test_production_settings_reject_default_pepper_and_insecure_cookie() -> None:
    with pytest.raises(ValidationError):
        Settings(app_env="production", session_cookie_secure=True)

    with pytest.raises(ValidationError):
        Settings(
            app_env="production",
            key_hash_pepper="a" * 40,
            session_cookie_secure=False,
        )

    valid_prod = Settings(
        app_env="production",
        key_hash_pepper="a" * 40,
        replay_worker_token="r" * 40,
        session_cookie_secure=True,
    )
    assert valid_prod.app_env == "production"


def test_json_log_formatter_redacts_sensitive_fields() -> None:
    redacted = redact_mapping(
        {
            "event": "auth_attempt",
            "authorization": "Bearer super-secret",
            "nested": {"password": "hunter2", "route": "/login"},
            "items": [{"raw_key": "rdk_secret", "status": 200}],
        }
    )
    assert redacted["authorization"] == "[REDACTED]"
    assert redacted["nested"]["password"] == "[REDACTED]"
    assert redacted["nested"]["route"] == "/login"
    assert redacted["items"][0]["raw_key"] == "[REDACTED]"
    assert redacted["items"][0]["status"] == 200

    record = logging.LogRecord(
        name="test",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="hello",
        args=(),
        exc_info=None,
    )
    record.cookie = "reprodeck_session=abc"
    formatted = json.loads(JsonLogFormatter().format(record))
    assert formatted["message"] == "hello"
    assert formatted["timestamp"].endswith("Z")
    assert formatted["context"]["cookie"] == "[REDACTED]"
