"""Defense-in-depth URL, message, and stack redaction shared across ingestion (FR-08)."""

import re
from urllib.parse import urlsplit, urlunsplit

MAX_MESSAGE_LENGTH = 2048
MAX_STACK_LENGTH = 8192
MAX_URL_LENGTH = 512

_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_BEARER_RE = re.compile(r"(?i)\b(bearer)\s+[A-Za-z0-9._\-+/=]+")
_JWT_RE = re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b")
_KV_SECRET_RE = re.compile(
    r"(?i)\b(password|passwd|pwd|token|secret|api_?key|authorization|cookie|set-cookie)"
    r"(\s*[:=]\s*)([^\s,;\"']+)"
)
_URL_QUERY_RE = re.compile(r"(https?://[^\s?#]+)[?#][^\s\"')]+")


def redact_url(raw_url: str, *, max_length: int = MAX_URL_LENGTH) -> tuple[str, bool]:
    """Strip query strings/fragments and redact emails or JWTs inside URL paths."""
    redacted = False
    value = raw_url.strip()

    parsed = urlsplit(value)
    if parsed.query or parsed.fragment:
        redacted = True
    # Rebuild without query, fragment, or userinfo credentials.
    netloc = parsed.netloc
    if "@" in netloc:
        netloc = netloc.rsplit("@", 1)[-1]
        redacted = True
    cleaned = urlunsplit((parsed.scheme, netloc, parsed.path, "", ""))

    if _EMAIL_RE.search(cleaned):
        cleaned = _EMAIL_RE.sub("[EMAIL_REDACTED]", cleaned)
        redacted = True
    if _JWT_RE.search(cleaned):
        cleaned = _JWT_RE.sub("[TOKEN_REDACTED]", cleaned)
        redacted = True

    if len(cleaned) > max_length:
        cleaned = cleaned[:max_length]
        redacted = True
    return cleaned, redacted


def redact_text(
    raw_text: str,
    *,
    max_length: int = MAX_MESSAGE_LENGTH,
) -> tuple[str, bool, bool]:
    """Redact tokens, emails, secret assignments, and URL query strings; truncate safely.

    Returns (sanitized_text, was_redacted, was_truncated).
    """
    value = raw_text
    was_redacted = False

    for pattern, replacement in (
        (_BEARER_RE, r"\1 [TOKEN_REDACTED]"),
        (_JWT_RE, "[TOKEN_REDACTED]"),
        (_URL_QUERY_RE, r"\1?[REDACTED]"),
        (_KV_SECRET_RE, r"\1\2[REDACTED]"),
        (_EMAIL_RE, "[EMAIL_REDACTED]"),
    ):
        new_value, count = pattern.subn(replacement, value)
        if count:
            was_redacted = True
            value = new_value

    was_truncated = False
    if len(value) > max_length:
        value = value[:max_length]
        was_truncated = True

    return value, was_redacted, was_truncated
