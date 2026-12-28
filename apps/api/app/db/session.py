"""SQLAlchemy 2.x engine and session lifecycle management."""

import logging
from collections.abc import Generator

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

logger = logging.getLogger("reprodeck.db")

_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None


def get_engine() -> Engine:
    """Lazily create the SQLAlchemy engine so unit tests can boot without a live DB."""
    global _engine
    if _engine is None:
        settings = get_settings()
        _engine = create_engine(
            settings.database_url,
            pool_pre_ping=True,
            future=True,
        )
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    """Return the lazily initialized sessionmaker bound to the active engine."""
    global _session_factory
    if _session_factory is None:
        _session_factory = sessionmaker(
            bind=get_engine(),
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
        )
    return _session_factory


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a database session and always closing it cleanly."""
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()


def check_db_connection() -> tuple[bool, str | None]:
    """Verify PostgreSQL connectivity for readiness probes without leaking credentials."""
    try:
        with get_engine().connect() as conn:
            conn.execute(text("SELECT 1"))
        return True, None
    except SQLAlchemyError as exc:
        logger.warning("Database readiness check failed", extra={"error_type": type(exc).__name__})
        return False, "database_unreachable"
    except Exception as exc:  # pragma: no cover - defensive guard for driver errors
        logger.warning("Unexpected readiness check error", extra={"error_type": type(exc).__name__})
        return False, "database_error"
