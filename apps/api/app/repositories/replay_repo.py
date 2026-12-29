"""PostgreSQL repository for replay plans, runs, and step outcomes."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.project import Project
from app.models.replay import ReplayPlan, ReplayRun, ReplayStep
from app.models.workspace import WorkspaceMember


def get_plan_for_capsule(db: Session, capsule_id: uuid.UUID) -> ReplayPlan | None:
    return db.execute(
        select(ReplayPlan).where(ReplayPlan.capsule_id == capsule_id)
    ).scalar_one_or_none()


def list_runs_for_capsule(
    db: Session, capsule_id: uuid.UUID, *, limit: int = 20
) -> list[ReplayRun]:
    return list(
        db.execute(
            select(ReplayRun)
            .where(ReplayRun.capsule_id == capsule_id)
            .order_by(ReplayRun.created_at.desc(), ReplayRun.id.desc())
            .limit(limit)
        )
        .scalars()
        .all()
    )


def get_run_for_user(
    db: Session, *, run_id: uuid.UUID, user_id: uuid.UUID
) -> tuple[ReplayRun, Project] | None:
    row = db.execute(
        select(ReplayRun, Project)
        .join(Project, Project.id == ReplayRun.project_id)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Project.workspace_id)
        .where(ReplayRun.id == run_id, WorkspaceMember.user_id == user_id)
    ).first()
    if row is None:
        return None
    return row[0], row[1]


def list_steps_for_run(db: Session, run_id: uuid.UUID) -> list[ReplayStep]:
    return list(
        db.execute(
            select(ReplayStep).where(ReplayStep.run_id == run_id).order_by(ReplayStep.step_no.asc())
        )
        .scalars()
        .all()
    )
