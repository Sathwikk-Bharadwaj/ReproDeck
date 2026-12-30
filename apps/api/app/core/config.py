"""Typed environment configuration with production safety checks."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

AppEnv = Literal["development", "test", "staging", "production"]

_DEV_DEFAULT_PEPPER = "dev-only-change-me-in-production-min-32-chars"
_DEV_DEFAULT_REPLAY_TOKEN = "dev-only-replay-worker-token-min-32-chars"  # noqa: S105


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env file."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_env: AppEnv = "development"
    app_name: str = "ReproDeck API"
    log_level: str = "INFO"

    key_hash_pepper: str = _DEV_DEFAULT_PEPPER
    session_cookie_name: str = "reprodeck_session"
    session_cookie_secure: bool = False
    session_ttl_hours: int = Field(default=168, ge=1, le=720)

    dashboard_origin: str = "http://localhost:5173"
    default_ingest_origins: str = "http://localhost:5174"

    database_url: str = (
        "postgresql+psycopg://reprodeck:reprodeck_dev_password@127.0.0.1:5432/reprodeck"
    )

    @field_validator("database_url", mode="before")
    @classmethod
    def normalize_database_url(cls, value: object) -> object:
        """Normalize PaaS postgres:// or postgresql:// URLs to SQLAlchemy psycopg3 dialect."""
        if isinstance(value, str):
            if value.startswith("postgres://"):
                return "postgresql+psycopg://" + value[len("postgres://") :]
            if value.startswith("postgresql://"):
                return "postgresql+psycopg://" + value[len("postgresql://") :]
        return value

    ingest_max_body_bytes: int = Field(default=262144, ge=1024, le=1048576)
    ingest_max_events_per_batch: int = Field(default=50, ge=1, le=200)
    ingest_max_event_data_bytes: int = Field(default=16384, ge=256, le=65536)

    replay_worker_url: str = "http://127.0.0.1:8090"
    replay_worker_token: str = _DEV_DEFAULT_REPLAY_TOKEN
    replay_artifacts_dir: str = ".replay-artifacts"
    replay_allowed_loopback_hosts: str = "127.0.0.1,localhost"
    replay_timeout_ms: int = Field(default=20000, ge=1000, le=30000)

    @property
    def ingest_origins_list(self) -> list[str]:
        """Parse comma-separated default ingestion origins cleanly."""
        return [o.strip() for o in self.default_ingest_origins.split(",") if o.strip()]

    @property
    def replay_loopback_hosts_set(self) -> frozenset[str]:
        """Lowercase hostnames explicitly opted in for local demo/test replay."""
        if self.app_env == "production":
            return frozenset()
        return frozenset(
            h.strip().lower() for h in self.replay_allowed_loopback_hosts.split(",") if h.strip()
        )

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        """Refuse to boot in staging/production with unsafe default secrets or cookie flags."""
        if self.app_env in {"staging", "production"}:
            if self.key_hash_pepper == _DEV_DEFAULT_PEPPER or len(self.key_hash_pepper) < 32:
                raise ValueError(
                    "KEY_HASH_PEPPER must be overridden with at least 32 characters in "
                    f"{self.app_env}."
                )
            if (
                self.replay_worker_token == _DEV_DEFAULT_REPLAY_TOKEN
                or len(self.replay_worker_token) < 32
            ):
                raise ValueError(
                    "REPLAY_WORKER_TOKEN must be overridden with at least 32 characters in "
                    f"{self.app_env}."
                )
            if self.app_env == "production" and not self.session_cookie_secure:
                raise ValueError("SESSION_COOKIE_SECURE must be true in production.")
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached settings instance (clear cache in tests if env changes)."""
    return Settings()
