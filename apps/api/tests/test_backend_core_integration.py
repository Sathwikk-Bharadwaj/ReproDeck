"""End-to-end Phase 2 integration tests executed against a REAL PostgreSQL database.

Never mocks PostgreSQL with SQLite. Skips explicitly if no reachable PostgreSQL instance
is available (set TEST_DATABASE_URL or start docker compose up -d).
"""

import os
import uuid
from collections.abc import Generator

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.core.rate_limit import default_rate_limiter
from app.db.session import get_db
from app.main import create_app
from app.models import AuditLog

_DEFAULT_PG = "postgresql+psycopg://reprodeck:reprodeck_dev_password@127.0.0.1:5432/reprodeck"


def _postgres_url() -> str:
    return os.environ.get("TEST_DATABASE_URL", _DEFAULT_PG)


def _postgres_available(url: str) -> bool:
    try:
        eng = create_engine(url, connect_args={"connect_timeout": 2})
        with eng.connect() as conn:
            conn.execute(text("SELECT 1"))
        eng.dispose()
        return True
    except Exception:
        return False


PG_URL = _postgres_url()
PG_AVAILABLE = _postgres_available(PG_URL)

pytestmark = pytest.mark.skipif(
    not PG_AVAILABLE,
    reason="Live PostgreSQL unavailable; start docker compose up -d or set TEST_DATABASE_URL.",
)


@pytest.fixture(scope="module")
def pg_schema() -> Generator[str, None, None]:
    """Run real Alembic upgrade -> downgrade -> upgrade to prove reversibility."""
    alembic_cfg = Config("alembic.ini")
    os.environ["ALEMBIC_DATABASE_URL"] = PG_URL
    command.upgrade(alembic_cfg, "head")
    command.downgrade(alembic_cfg, "base")
    command.upgrade(alembic_cfg, "head")
    yield PG_URL


@pytest.fixture
def db_session(pg_schema: str) -> Generator[Session, None, None]:
    engine = create_engine(pg_schema, future=True)
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    session = factory()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture
def settings() -> Settings:
    return Settings(
        app_env="test",
        database_url=PG_URL,
        key_hash_pepper="test-pepper-at-least-32-characters-long",
        dashboard_origin="http://localhost:5173",
        log_level="WARNING",
    )


@pytest.fixture
def client(
    pg_schema: str,
    settings: Settings,
) -> Generator[TestClient, None, None]:
    default_rate_limiter.reset()
    engine = create_engine(pg_schema, future=True)
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    app = create_app(settings)

    def override_get_db() -> Generator[Session, None, None]:
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = lambda: settings

    with TestClient(app) as tc:
        yield tc
    engine.dispose()


def _unique_email(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}@example.test"


def test_auth_projects_sdk_keys_idor_and_audit_flow(
    client: TestClient,
    db_session: Session,
) -> None:
    origin = {"Origin": "http://localhost:5173"}
    alice_email = _unique_email("alice")
    bob_email = _unique_email("bob")

    # 1. Register Alice (creates default workspace + HttpOnly cookie)
    r_reg = client.post(
        "/api/v1/auth/register",
        json={"email": alice_email, "password": "secure-password-123", "display_name": "Alice"},
        headers=origin,
    )
    assert r_reg.status_code == 201
    assert "HttpOnly" in r_reg.headers["set-cookie"]
    assert len(r_reg.json()["workspaces"]) == 1

    # Duplicate email rejected
    r_dup = client.post(
        "/api/v1/auth/register",
        json={"email": alice_email, "password": "secure-password-123", "display_name": "Alice2"},
        headers=origin,
    )
    assert r_dup.status_code == 409

    # 2. Alice creates & updates a project
    r_proj = client.post(
        "/api/v1/projects",
        json={
            "name": "Checkout Staging",
            "environment": "staging",
            "allowed_origins": ["http://localhost:5174"],
        },
        headers=origin,
    )
    assert r_proj.status_code == 201
    project_id = r_proj.json()["id"]

    r_patch = client.patch(
        f"/api/v1/projects/{project_id}",
        json={"name": "Checkout App Staging", "retention_days": 14},
        headers=origin,
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["name"] == "Checkout App Staging"
    assert r_patch.json()["retention_days"] == 14

    # 3. SDK key lifecycle: create (raw shown once), list (no raw), rotate, revoke
    r_key = client.post(
        f"/api/v1/projects/{project_id}/sdk-keys",
        json={"label": "Primary staging key"},
        headers=origin,
    )
    assert r_key.status_code == 201
    raw_key = r_key.json()["raw_key"]
    key_id = r_key.json()["key"]["id"]
    assert raw_key.startswith("rdk_")

    r_list = client.get(f"/api/v1/projects/{project_id}/sdk-keys")
    assert r_list.status_code == 200
    assert raw_key not in r_list.text
    assert "key_hash" not in r_list.text

    r_rot = client.post(
        f"/api/v1/projects/{project_id}/sdk-keys/{key_id}/rotate",
        headers=origin,
    )
    assert r_rot.status_code == 201
    new_raw = r_rot.json()["raw_key"]
    new_key_id = r_rot.json()["key"]["id"]
    assert new_raw != raw_key

    r_rev = client.post(
        f"/api/v1/projects/{project_id}/sdk-keys/{new_key_id}/revoke",
        headers=origin,
    )
    assert r_rev.status_code == 200
    assert r_rev.json()["revoked_at"] is not None

    # 4. Logout revokes DB session immediately
    assert client.post("/api/v1/auth/logout", headers=origin).status_code == 204
    assert client.get("/api/v1/auth/me").status_code == 401

    # 5. SDK write key cannot access dashboard routes
    assert (
        client.get("/api/v1/projects", headers={"Authorization": f"Bearer {new_raw}"}).status_code
        == 401
    )

    # 6. Register Bob and verify cross-workspace IDOR returns 404
    r_bob = client.post(
        "/api/v1/auth/register",
        json={"email": bob_email, "password": "secure-password-456", "display_name": "Bob"},
        headers=origin,
    )
    assert r_bob.status_code == 201
    assert client.get(f"/api/v1/projects/{project_id}").status_code == 404
    assert (
        client.patch(
            f"/api/v1/projects/{project_id}", json={"name": "Hijacked"}, headers=origin
        ).status_code
        == 404
    )
    assert client.get(f"/api/v1/projects/{project_id}/sdk-keys").status_code == 404

    # 7. Audit logs persisted
    actions = list(
        db_session.execute(select(AuditLog.action).where(AuditLog.project_id == project_id))
        .scalars()
        .all()
    )
    for expected in (
        "project.created",
        "project.updated",
        "sdk_key.created",
        "sdk_key.rotated",
        "sdk_key.revoked",
    ):
        assert expected in actions


def test_login_invalid_credentials_and_rate_limit(client: TestClient) -> None:
    origin = {"Origin": "http://localhost:5173"}
    email = _unique_email("ratelimit")
    for _ in range(10):
        resp = client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "wrong-password"},
            headers=origin,
        )
        assert resp.status_code == 401
    limited = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "wrong-password"},
        headers=origin,
    )
    assert limited.status_code == 429
    assert int(limited.headers["Retry-After"]) >= 1
