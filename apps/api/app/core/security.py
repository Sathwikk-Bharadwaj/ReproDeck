"""Cryptographic primitives: Argon2id passwords and HMAC-SHA256 tokens/keys (ADR-0004)."""

import hashlib
import hmac
import secrets
from typing import Final

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError

_password_hasher = PasswordHasher()
# Precomputed dummy hash mitigates user-enumeration timing differences on unknown emails.
_DUMMY_PASSWORD_HASH: Final[str] = _password_hasher.hash("reprodeck-dummy-timing-shield-value")

SDK_KEY_PREFIX_TAG: Final[str] = "rdk_"


def hash_password(plain_password: str) -> str:
    """Hash a user password with Argon2id (memory-hard, salted, login-only)."""
    return _password_hasher.hash(plain_password)


def verify_password(plain_password: str, stored_hash: str) -> bool:
    """Verify a user password against an Argon2id hash in constant time."""
    try:
        return bool(_password_hasher.verify(stored_hash, plain_password))
    except (VerifyMismatchError, InvalidHashError):
        return False


def verify_dummy_password(plain_password: str) -> None:
    """Burn comparable Argon2id time when an email lookup misses to reduce timing skew."""
    verify_password(plain_password, _DUMMY_PASSWORD_HASH)


def hash_secret_token(raw_token: str, pepper: str) -> str:
    """Compute keyed HMAC-SHA256 hex digest for high-entropy session tokens and SDK keys."""
    return hmac.new(
        pepper.encode("utf-8"),
        raw_token.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def constant_time_equals(left: str, right: str) -> bool:
    """Compare two hex digests or tokens without timing side channels."""
    return hmac.compare_digest(left.encode("utf-8"), right.encode("utf-8"))


def generate_session_token() -> str:
    """Generate a CSPRNG opaque dashboard session token (>=256 bits entropy)."""
    return secrets.token_urlsafe(32)


def generate_sdk_write_key() -> tuple[str, str]:
    """Generate a scoped SDK write key returning (raw_key, non_secret_prefix).

    Format: rdk_<8-hex-prefix>_<32-byte-urlsafe-secret>
    """
    short_prefix = secrets.token_hex(4)
    secret_part = secrets.token_urlsafe(32)
    raw_key = f"{SDK_KEY_PREFIX_TAG}{short_prefix}_{secret_part}"
    display_prefix = f"{SDK_KEY_PREFIX_TAG}{short_prefix}"
    return raw_key, display_prefix
