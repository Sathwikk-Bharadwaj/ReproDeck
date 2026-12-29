"""Unit tests for Argon2id password hashing, HMAC-SHA256 tokens, and SDK key generation."""

from app.core.security import (
    constant_time_equals,
    generate_sdk_write_key,
    generate_session_token,
    hash_password,
    hash_secret_token,
    verify_dummy_password,
    verify_password,
)


def test_argon2id_password_hash_and_verify() -> None:
    pw_hash = hash_password("correct-horse-battery-staple")
    assert pw_hash.startswith("$argon2id$")
    assert "correct-horse-battery-staple" not in pw_hash
    assert verify_password("correct-horse-battery-staple", pw_hash) is True
    assert verify_password("wrong-password", pw_hash) is False
    assert verify_password("anything", "not-a-valid-hash") is False
    verify_dummy_password("probe-password")


def test_hmac_secret_token_hashing_and_constant_time_compare() -> None:
    t1 = generate_session_token()
    t2 = generate_session_token()
    assert t1 != t2
    assert len(t1) >= 40

    h1 = hash_secret_token(t1, "pepper-one-at-least-32-chars-long")
    h1_same = hash_secret_token(t1, "pepper-one-at-least-32-chars-long")
    h1_diff_pepper = hash_secret_token(t1, "pepper-two-at-least-32-chars-long")

    assert constant_time_equals(h1, h1_same) is True
    assert constant_time_equals(h1, h1_diff_pepper) is False
    assert t1 not in h1


def test_sdk_write_key_format_and_uniqueness() -> None:
    raw1, prefix1 = generate_sdk_write_key()
    raw2, prefix2 = generate_sdk_write_key()
    assert raw1.startswith(f"{prefix1}_")
    assert prefix1.startswith("rdk_")
    assert len(raw1) >= 50
    assert raw1 != raw2
    assert prefix1 != prefix2
