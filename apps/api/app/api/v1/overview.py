"""Real PostgreSQL aggregation for the Developer Overview dashboard."""

from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.capsule import Capsule
from app.models.project import Project
from app.models.telemetry import ERROR_EVENT_TYPES, BrowserSession, Event, IngestionBatch
from app.models.user import User
from app.models.workspace import WorkspaceMember
from app.schemas.overview import (
    OverviewResponse,
    ProjectHealthItem,
    RecentCapsuleItem,
    TopErrorItem,
)

router = APIRouter(prefix="/overview", tags=["overview"])


@router.get("", response_model=OverviewResponse)
def get_overview(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> OverviewResponse:
    """Summarize live SDK connectivity, 24h session volume, rejections, errors, and capsules."""
    since = datetime.now(UTC) - timedelta(hours=24)

    projects = list(
        db.execute(
            select(Project)
            .join(WorkspaceMember, WorkspaceMember.workspace_id == Project.workspace_id)
            .where(WorkspaceMember.user_id == current_user.id, Project.archived_at.is_(None))
            .order_by(Project.created_at.desc())
        )
        .scalars()
        .all()
    )
    project_ids = [p.id for p in projects]
    proj_by_id = {p.id: p for p in projects}

    if not project_ids:
        return OverviewResponse(
            sessions_last_24h=0,
            ingestion_rejected_last_24h=0,
            active_projects_count=0,
            connected_projects_count=0,
            open_capsules_count=0,
            recent_capsules=[],
            projects_health=[],
            top_error_types=[],
        )

    sessions_last_24h = int(
        db.execute(
            select(func.count(BrowserSession.id)).where(
                BrowserSession.project_id.in_(project_ids),
                BrowserSession.last_event_at >= since,
            )
        ).scalar_one()
    )

    rejected_24h = int(
        db.execute(
            select(func.coalesce(func.sum(IngestionBatch.rejected_count), 0)).where(
                IngestionBatch.project_id.in_(project_ids),
                IngestionBatch.received_at >= since,
            )
        ).scalar_one()
    )

    open_capsules_count = int(
        db.execute(
            select(func.count(Capsule.id)).where(
                Capsule.project_id.in_(project_ids),
                Capsule.status.in_(("draft", "open", "investigating")),
            )
        ).scalar_one()
    )

    recent_cap_rows = list(
        db.execute(
            select(Capsule)
            .where(Capsule.project_id.in_(project_ids))
            .order_by(Capsule.created_at.desc())
            .limit(5)
        )
        .scalars()
        .all()
    )
    recent_capsules = [
        RecentCapsuleItem(
            id=c.id,
            title=c.title,
            severity=c.severity,
            status=c.status,
            environment=proj_by_id[c.project_id].environment,
            completeness_status=c.completeness_status,
            created_at=c.created_at,
        )
        for c in recent_cap_rows
    ]

    per_proj_rows = db.execute(
        select(
            BrowserSession.project_id,
            func.max(BrowserSession.last_event_at),
            func.count(BrowserSession.id).filter(BrowserSession.last_event_at >= since),
            func.coalesce(
                func.sum(BrowserSession.error_count).filter(BrowserSession.last_event_at >= since),
                0,
            ),
        )
        .where(BrowserSession.project_id.in_(project_ids))
        .group_by(BrowserSession.project_id)
    ).all()

    stats_by_project = {
        row[0]: (row[1], int(row[2] or 0), int(row[3] or 0)) for row in per_proj_rows
    }

    projects_health: list[ProjectHealthItem] = []
    connected_count = 0
    for proj in projects:
        last_evt, ses_24h, err_24h = stats_by_project.get(proj.id, (None, 0, 0))
        connected = last_evt is not None and last_evt >= since
        if connected:
            connected_count += 1
        projects_health.append(
            ProjectHealthItem(
                id=proj.id,
                name=proj.name,
                environment=proj.environment,
                last_event_at=last_evt,
                sessions_24h=ses_24h,
                errors_24h=err_24h,
                connected=connected,
            )
        )

    error_type_expr = func.coalesce(Event.data_json["error_type"].astext, "Error")
    top_err_rows = db.execute(
        select(Event.event_type, error_type_expr, func.count(Event.id))
        .where(
            Event.project_id.in_(project_ids),
            Event.event_type.in_(ERROR_EVENT_TYPES),
            Event.occurred_at >= since,
        )
        .group_by(Event.event_type, error_type_expr)
        .order_by(func.count(Event.id).desc())
        .limit(5)
    ).all()

    top_error_types = [
        TopErrorItem(event_type=row[0], error_type=row[1], count=int(row[2]))
        for row in top_err_rows
    ]

    return OverviewResponse(
        sessions_last_24h=sessions_last_24h,
        ingestion_rejected_last_24h=rejected_24h,
        active_projects_count=len(projects),
        connected_projects_count=connected_count,
        open_capsules_count=open_capsules_count,
        recent_capsules=recent_capsules,
        projects_health=projects_health,
        top_error_types=top_error_types,
    )
