"""Formal Draft 2020-12 validation of canonical event schema and shared fixtures."""

import json
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

REPO_ROOT = Path(__file__).resolve().parents[3]
SCHEMA_PATH = REPO_ROOT / "docs" / "api" / "event-v1.schema.json"
FIXTURES_DIR = REPO_ROOT / "tests" / "fixtures"


def _load_validator() -> Draft202012Validator:
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema, format_checker=FormatChecker())


def test_valid_checkout_fixture_passes_json_schema() -> None:
    validator = _load_validator()
    payload = json.loads((FIXTURES_DIR / "valid-checkout-batch.json").read_text(encoding="utf-8"))
    events = payload["batch"]["events"]
    assert len(events) == 6
    for idx, event in enumerate(events):
        errors = list(validator.iter_errors(event))
        assert errors == [], f"Event {idx} failed schema: {errors}"


def test_partial_invalid_fixture_yields_expected_counts() -> None:
    validator = _load_validator()
    payload = json.loads((FIXTURES_DIR / "partial-invalid-batch.json").read_text(encoding="utf-8"))
    events = payload["batch"]["events"]
    accepted = 0
    rejected = 0
    for event in events:
        if validator.is_valid(event):
            accepted += 1
        else:
            rejected += 1
    assert accepted == payload["expected"]["accepted"]
    assert rejected == payload["expected"]["rejected"]
