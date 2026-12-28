"""Structured JSON logging with automatic request ID enrichment and secret redaction."""

import json
import logging
import sys
from datetime import UTC, datetime
from typing import Any

from app.core.request_context import get_request_id

SENSITIVE_FIELD_NAMES = frozenset(
    {
        "authorization",
        "cookie",
        "set-cookie",
        "password",
        "password_hash",
        "raw_key",
        "api_key",
        "project_key",
        "token",
        "key_hash",
        "key_hash_pepper",
        "secret",
        "access_token",
        "refresh_token",
    }
)

_STANDARD_ATTRS = frozenset(logging.makeLogRecord({}).__dict__.keys())


def redact_mapping(value: Any) -> Any:
    """Recursively redact sensitive field names from structured log data."""
    if isinstance(value, dict):
        sanitized: dict[str, Any] = {}
        for k, v in value.items():
            if str(k).lower() in SENSITIVE_FIELD_NAMES:
                sanitized[str(k)] = "[REDACTED]"
            else:
                sanitized[str(k)] = redact_mapping(v)
        return sanitized
    if isinstance(value, list):
        return [redact_mapping(item) for item in value]
    return value


class JsonLogFormatter(logging.Formatter):
    """Render every log record as a single JSON object with UTC timestamp and request_id."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": get_request_id() or None,
        }

        extras = {
            k: v for k, v in record.__dict__.items() if k not in _STANDARD_ATTRS and k != "taskName"
        }
        if extras:
            payload["context"] = redact_mapping(extras)

        if record.exc_info:
            payload["exc_type"] = record.exc_info[0].__name__ if record.exc_info[0] else None

        return json.dumps(payload, default=str)


def configure_logging(level: str = "INFO") -> None:
    """Configure root logger once to emit structured JSON to stdout."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonLogFormatter())

    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(level.upper())

    # Keep uvicorn access logs structured via our own request middleware
    logging.getLogger("uvicorn.access").disabled = True
