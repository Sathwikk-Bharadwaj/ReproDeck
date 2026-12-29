"""Controlled Playwright replay plan, execution, screenshot, and .spec.ts export API."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_csrf
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models.user import User
from app.schemas.replay import (
    ReplayPlanOut,
    ReplayPlanUpdateRequest,
    ReplayRunCreateRequest,
    ReplayRunDetailOut,
    ReplayRunOut,
)
from app.services import replay_service

router = APIRouter(tags=["replay"])


@router.get("/capsules/{capsule_id}/replay-plan", response_model=ReplayPlanOut)
def get_replay_plan(
    capsule_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ReplayPlanOut:
    return replay_service.get_replay_plan(
        db, capsule_id=capsule_id, user=current_user, settings=settings
    )


@router.put(
    "/capsules/{capsule_id}/replay-plan",
    response_model=ReplayPlanOut,
    dependencies=[Depends(require_csrf)],
)
def save_replay_plan(
    capsule_id: uuid.UUID,
    payload: ReplayPlanUpdateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ReplayPlanOut:
    return replay_service.save_replay_plan(
        db, capsule_id=capsule_id, payload=payload, user=current_user, settings=settings
    )


@router.post(
    "/capsules/{capsule_id}/replay-runs",
    response_model=ReplayRunDetailOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf)],
)
def trigger_replay_run(
    capsule_id: uuid.UUID,
    payload: ReplayRunCreateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ReplayRunDetailOut:
    return replay_service.trigger_replay_run(
        db,
        capsule_id=capsule_id,
        timeout_ms=payload.timeout_ms,
        user=current_user,
        settings=settings,
    )


@router.get("/capsules/{capsule_id}/replay-runs", response_model=list[ReplayRunOut])
def list_replay_runs(
    capsule_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> list[ReplayRunOut]:
    return replay_service.list_replay_runs(db, capsule_id=capsule_id, user=current_user)


@router.get("/replay-runs/{run_id}", response_model=ReplayRunDetailOut)
def get_replay_run(
    run_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> ReplayRunDetailOut:
    return replay_service.get_replay_run(db, run_id=run_id, user=current_user)


@router.get("/replay-runs/{run_id}/screenshot")
def get_replay_screenshot(
    run_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Response:
    data = replay_service.get_replay_screenshot_bytes(
        db, run_id=run_id, user=current_user, settings=settings
    )
    return Response(
        content=data,
        media_type="image/png",
        headers={
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline",
            "Cache-Control": "private, max-age=300",
        },
    )


@router.get("/capsules/{capsule_id}/export/playwright")
def export_playwright_spec(
    capsule_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Response:
    filename, content = replay_service.export_playwright_spec(
        db, capsule_id=capsule_id, user=current_user, settings=settings
    )
    return Response(
        content=content,
        media_type="text/plain; charset=utf-8",
        headers={
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )
