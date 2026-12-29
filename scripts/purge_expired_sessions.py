"""Automated retention sweep for expired browser sessions and auth tokens (ADR-0008).

Deletes raw sessions whose last_event_at exceeds their project's retention_days while preserving
linked Bug Capsules (session_id -> NULL, session_deleted_at stamped, snapshot & notes intact).
Defaults to --dry-run unless --apply is explicitly passed.
"""

from __future__ import annotations

import argparse
import sys
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "apps" / "api"))


def run_retention_sweep(
    db: Session,
    *,
    now: datetime,
    apply: bool,
    project_id: uuid.UUID | None = None,
) -> dict[str, int]:
    """Scan projects and purge expired raw sessions and expired auth sessions safely."""
    from app.models.project import Project
    from app.models.telemetry import BrowserSession
    from app.models.user import UserSession
    from app.repositories import audit_repo, capsule_repo, telemetry_repo

    proj_stmt = select(Project)
    if project_id is not None:
        proj_stmt = proj_stmt.where(Project.id == project_id)
    projects = list(db.execute(proj_stmt).scalars().all())

    sessions_matched = 0
    sessions_purged = 0
    capsules_preserved = 0

    for project in projects:
        cutoff = now - timedelta(days=project.retention_days)
        expired = list(
            db.execute(
                select(BrowserSession).where(
                    BrowserSession.project_id == project.id,
                    BrowserSession.last_event_at < cutoff,
                )
            )
            .scalars()
            .all()
        )
        sessions_matched += len(expired)
        if not apply:
            continue

        for sess in expired:
            affected = capsule_repo.mark_capsules_session_deleted(db, session_id=sess.id, now=now)
            capsules_preserved += affected
            client_ref = sess.client_session_id
            telemetry_repo.delete_session(db, sess)
            audit_repo.record_event(
                db,
                workspace_id=project.workspace_id,
                project_id=project.id,
                actor_user_id=None,
                action="session.retention_purged",
                resource_type="session",
                resource_id=str(sess.id),
                metadata={
                    "client_session_id": client_ref,
                    "retention_days": project.retention_days,
                    "affected_capsules": affected,
                },
            )
            sessions_purged += 1

    expired_auth_count = len(
        list(db.execute(select(UserSession.id).where(UserSession.expires_at < now)).scalars().all())
    )
    purged_auth_count = 0
    if apply and expired_auth_count > 0:
        db.execute(delete(UserSession).where(UserSession.expires_at < now))
        purged_auth_count = expired_auth_count

    if apply:
        db.commit()

    return {
        "projects_scanned": len(projects),
        "sessions_matched": sessions_matched,
        "sessions_purged": sessions_purged,
        "capsules_preserved": capsules_preserved,
        "expired_auth_matched": expired_auth_count,
        "expired_auth_purged": purged_auth_count,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Purge expired ReproDeck sessions per retention.")
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Execute deletions (default is safe --dry-run).",
    )
    parser.add_argument("--project-id", type=uuid.UUID, default=None, help="Limit to one project.")
    args = parser.parse_args()

    from app.core.config import get_settings

    settings = get_settings()
    engine = create_engine(settings.database_url, future=True)
    try:
        with Session(engine) as db:
            stats = run_retention_sweep(
                db,
                now=datetime.now(UTC),
                apply=args.apply,
                project_id=args.project_id,
            )
    finally:
        engine.dispose()

    mode = "APPLY" if args.apply else "DRY-RUN"
    print(f"[{mode}] Retention sweep summary: {stats}")


if __name__ == "__main__":
    main()
