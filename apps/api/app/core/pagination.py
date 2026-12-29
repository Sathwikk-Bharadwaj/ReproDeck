"""Opaque base64url cursor encoding/decoding for deterministic keyset pagination."""

import base64
import json
import uuid
from datetime import datetime
from typing import Any

from fastapi import status

from app.core.errors import AppError


def encode_cursor(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_cursor(token: str) -> dict[str, Any]:
    try:
        padding = "=" * (-len(token) % 4)
        decoded = base64.urlsafe_b64decode((token + padding).encode("ascii"))
        data = json.loads(decoded.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("Cursor payload must be an object.")
        return data
    except Exception as exc:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_CURSOR",
            message="Pagination cursor is invalid.",
        ) from exc


def parse_uuid_cursor(data: dict[str, Any], key: str = "id") -> uuid.UUID:
    try:
        return uuid.UUID(str(data[key]))
    except Exception as exc:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_CURSOR",
            message="Pagination cursor is invalid.",
        ) from exc


def parse_datetime_cursor(data: dict[str, Any], key: str = "ts") -> datetime:
    try:
        return datetime.fromisoformat(str(data[key]).replace("Z", "+00:00"))
    except Exception as exc:
        raise AppError(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_CURSOR",
            message="Pagination cursor is invalid.",
        ) from exc
