"""Controlled Playwright replay service communicating with the isolated replay worker."""

import base64
import json
import urllib.error
import urllib.request
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import AppError
from app.models.capsule import Capsule
from app.models.project import Project
from app.models.replay import REPLAY_HONEST_NOTICE, ReplayPlan, ReplayRun, ReplayStep
from app.models.telemetry import Event
from app.models.user import User
from app.repositories import audit_repo, capsule_repo, replay_repo
from app.schemas.replay import (
    ReplayPlanOut,
    ReplayPlanUpdateRequest,
    ReplayRunDetailOut,
    ReplayRunOut,
    ReplayStepOut,
)
from app.services.replay_translator import build_playwright_spec, derive_replay_draft
from app.services.replay_url_guard import validate_base_url, validate_step_target

_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024
_MAX_WORKER_RESPONSE_BYTES = 4 * 1024 * 1024


def _require_capsule(db: Session, capsule_id: uuid.UUID, user: User) -> tuple[Capsule, Project]:
    row = capsule_repo.get_capsule_with_project_for_user(db, capsule_id=capsule_id, user_id=user.id)
    if row is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="CAPSULE_NOT_FOUND",
            message="Bug Capsule not found.",
        )
    return row


def _capsule_events(db: Session, capsule: Capsule) -> list[Event]:
    if capsule.session_id is None or capsule.session_deleted_at is not None:
        return []
    return list(
        db.execute(
            select(Event)
            .where(
                Event.session_id == capsule.session_id,
                Event.occurred_at >= capsule.time_start,
                Event.occurred_at <= capsule.time_end,
            )
            .order_by(Event.sequence_no.asc())
            .limit(500)
        )
        .scalars()
        .all()
    )


def _default_origin(project: Project, settings: Settings) -> str:
    if project.allowed_origins:
        return str(project.allowed_origins[0])
    if settings.ingest_origins_list:
        return settings.ingest_origins_list[0]
    return "http://127.0.0.1:5174"


def _screenshot_path(settings: Settings, run_id: uuid.UUID) -> Path:
    root = Path(settings.replay_artifacts_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    # Filename strictly derived from UUID primary key — zero user-controlled path segments.
    candidate = (root / f"{run_id}.png").resolve()
    if candidate.parent != root:
        raise AppError(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code="ARTIFACT_PATH_ERROR",
            message="Invalid replay screenshot artifact path.",
        )
    return candidate


def _save_screenshot(settings: Settings, run_id: uuid.UUID, b64_data: str | None) -> bool:
    if not b64_data or not isinstance(b64_data, str):
        return False
    try:
        raw = base64.b64decode(b64_data, validate=True)
    except Exception:
        return False
    if len(raw) > _MAX_SCREENSHOT_BYTES or not raw.startswith(_PNG_MAGIC):
        return False
    _screenshot_path(settings, run_id).write_bytes(raw)
    return True


def get_replay_plan(
    db: Session, *, capsule_id: uuid.UUID, user: User, settings: Settings
) -> ReplayPlanOut:
    capsule, project = _require_capsule(db, capsule_id, user)
    existing = replay_repo.get_plan_for_capsule(db, capsule.id)
    if existing is not None:
        return ReplayPlanOut(
            id=existing.id,
            capsule_id=existing.capsule_id,
            project_id=existing.project_id,
            base_url=existing.base_url,
            allowed_hosts=list(existing.allowed_hosts),
            steps=list(existing.steps_json),
            expected_error_signature=existing.expected_error_signature,
            is_saved=True,
            worker_notice=REPLAY_HONEST_NOTICE,
            updated_at=existing.updated_at,
        )

    events = _capsule_events(db, capsule)
    base_url, allowed_hosts, steps, expected_sig = derive_replay_draft(
        events=events, default_origin=_default_origin(project, settings)
    )
    return ReplayPlanOut(
        id=None,
        capsule_id=capsule.id,
        project_id=project.id,
        base_url=base_url,
        allowed_hosts=allowed_hosts,
        steps=steps,
        expected_error_signature=expected_sig,
        is_saved=False,
        worker_notice=REPLAY_HONEST_NOTICE,
        updated_at=None,
    )


def save_replay_plan(
    db: Session,
    *,
    capsule_id: uuid.UUID,
    payload: ReplayPlanUpdateRequest,
    user: User,
    settings: Settings,
) -> ReplayPlanOut:
    capsule, project = _require_capsule(db, capsule_id, user)
    normalized_base, normalized_hosts = validate_base_url(
        payload.base_url,
        payload.allowed_hosts,
        allow_loopback_hosts=settings.replay_loopback_hosts_set,
        resolve_dns=False,
    )

    steps_clean: list[dict[str, Any]] = []
    for idx, step in enumerate(payload.steps, start=1):
        target = validate_step_target(step.action, step.target)
        steps_clean.append(
            {
                "step_no": idx,
                "action": step.action,
                "target": target,
                "source_event_seq": step.source_event_seq,
                "note": step.note.strip() if step.note else None,
            }
        )

    plan = replay_repo.get_plan_for_capsule(db, capsule.id)
    now = datetime.now(UTC)
    if plan is None:
        plan = ReplayPlan(
            id=uuid.uuid4(),
            capsule_id=capsule.id,
            project_id=project.id,
            base_url=normalized_base,
            allowed_hosts=normalized_hosts,
            steps_json=steps_clean,
            expected_error_signature=(
                payload.expected_error_signature.strip()
                if payload.expected_error_signature
                else None
            ),
            updated_by=user.id,
        )
        db.add(plan)
    else:
        plan.base_url = normalized_base
        plan.allowed_hosts = normalized_hosts
        plan.steps_json = steps_clean
        plan.expected_error_signature = (
            payload.expected_error_signature.strip() if payload.expected_error_signature else None
        )
        plan.updated_by = user.id
        plan.updated_at = now

    db.flush()
    audit_repo.record_event(
        db,
        workspace_id=project.workspace_id,
        project_id=project.id,
        actor_user_id=user.id,
        action="replay.plan_saved",
        resource_type="replay_plan",
        resource_id=str(plan.id),
        metadata={"capsule_id": str(capsule.id), "step_count": len(steps_clean)},
    )
    db.commit()
    db.refresh(plan)
    return ReplayPlanOut(
        id=plan.id,
        capsule_id=plan.capsule_id,
        project_id=plan.project_id,
        base_url=plan.base_url,
        allowed_hosts=list(plan.allowed_hosts),
        steps=list(plan.steps_json),
        expected_error_signature=plan.expected_error_signature,
        is_saved=True,
        worker_notice=REPLAY_HONEST_NOTICE,
        updated_at=plan.updated_at,
    )


def _call_worker(
    *,
    worker_url: str,
    worker_token: str,
    job_payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    endpoint = f"{worker_url.rstrip('/')}/run"
    if not endpoint.startswith(("http://", "https://")):
        raise ValueError("REPLAY_WORKER_URL must use http:// or https://.")
    body = json.dumps(job_payload).encode("utf-8")
    req = urllib.request.Request(  # noqa: S310
        endpoint,
        data=body,
        headers={
            "Content-Type": "application/json",
            "X-Replay-Worker-Token": worker_token,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout_sec) as resp:  # noqa: S310
        raw = resp.read(_MAX_WORKER_RESPONSE_BYTES + 1)
    if len(raw) > _MAX_WORKER_RESPONSE_BYTES:
        raise ValueError("Replay worker response exceeded size cap.")
    parsed = json.loads(raw.decode("utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError("Replay worker returned unexpected payload shape.")
    return parsed


def trigger_replay_run(
    db: Session,
    *,
    capsule_id: uuid.UUID,
    timeout_ms: int | None,
    user: User,
    settings: Settings,
) -> ReplayRunDetailOut:
    capsule, project = _require_capsule(db, capsule_id, user)
    plan_out = get_replay_plan(db, capsule_id=capsule.id, user=user, settings=settings)

    # Full SSRF + DNS resolution check right before invoking worker.
    normalized_base, normalized_hosts = validate_base_url(
        plan_out.base_url,
        plan_out.allowed_hosts,
        allow_loopback_hosts=settings.replay_loopback_hosts_set,
        resolve_dns=True,
    )
    for step in plan_out.steps:
        validate_step_target(str(step.get("action", "")), str(step.get("target", "")))

    effective_timeout = timeout_ms or settings.replay_timeout_ms
    run = ReplayRun(
        id=uuid.uuid4(),
        capsule_id=capsule.id,
        plan_id=plan_out.id,
        project_id=project.id,
        triggered_by=user.id,
        status="running",
        target_base_url=normalized_base,
        allowed_hosts=normalized_hosts,
        timeout_ms=effective_timeout,
        worker_notice=REPLAY_HONEST_NOTICE,
        started_at=datetime.now(UTC),
    )
    db.add(run)
    db.commit()
    db.refresh(run)

    job_payload = {
        "run_id": str(run.id),
        "base_url": normalized_base,
        "allowed_hosts": normalized_hosts,
        "allow_loopback_hosts": sorted(settings.replay_loopback_hosts_set),
        "steps": plan_out.steps,
        "expected_error_signature": plan_out.expected_error_signature,
        "timeout_ms": effective_timeout,
    }

    step_models: list[ReplayStep] = []
    try:
        worker_res = _call_worker(
            worker_url=settings.replay_worker_url,
            worker_token=settings.replay_worker_token,
            job_payload=job_payload,
            timeout_sec=(effective_timeout / 1000.0) + 5.0,
        )
        allowed_statuses = {
            "completed",
            "diverged",
            "failed",
            "blocked",
            "timed_out",
        }
        w_status = str(worker_res.get("status", "failed"))
        run.status = w_status if w_status in allowed_statuses else "failed"
        run.reproduced_expected_error = bool(worker_res.get("reproduced_expected_error", False))
        observed = worker_res.get("observed_errors")
        run.observed_errors_json = observed if isinstance(observed, list) else []
        div_summary = worker_res.get("divergence_summary")
        run.divergence_summary = str(div_summary)[:1000] if div_summary else None
        run.has_screenshot = _save_screenshot(settings, run.id, worker_res.get("screenshot_b64"))

        raw_steps = worker_res.get("steps")
        if isinstance(raw_steps, list):
            for s in raw_steps[:25]:
                if not isinstance(s, dict):
                    continue
                st_status = str(s.get("status", "failed"))
                if st_status not in {"passed", "failed", "blocked", "skipped"}:
                    st_status = "failed"
                st_action = str(s.get("action", "navigate"))
                if st_action not in {"navigate", "click"}:
                    continue
                step_models.append(
                    ReplayStep(
                        id=uuid.uuid4(),
                        run_id=run.id,
                        step_no=int(s.get("step_no", len(step_models) + 1)),
                        action=st_action,
                        target=str(s.get("target", ""))[:240],
                        status=st_status,
                        duration_ms=(
                            int(s["duration_ms"]) if isinstance(s.get("duration_ms"), int) else None
                        ),
                        error_message=(
                            str(s["error_message"])[:400] if s.get("error_message") else None
                        ),
                    )
                )
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as exc:
        run.status = "failed"
        run.divergence_summary = (
            f"Isolated replay worker unavailable or errored: {type(exc).__name__}: {str(exc)[:240]}"
        )
        for idx, st in enumerate(plan_out.steps, start=1):
            step_models.append(
                ReplayStep(
                    id=uuid.uuid4(),
                    run_id=run.id,
                    step_no=idx,
                    action=str(st.get("action", "navigate")),
                    target=str(st.get("target", ""))[:240],
                    status="skipped",
                    duration_ms=None,
                    error_message="Replay worker could not be reached.",
                )
            )

    run.finished_at = datetime.now(UTC)
    for sm in step_models:
        db.add(sm)

    audit_repo.record_event(
        db,
        workspace_id=project.workspace_id,
        project_id=project.id,
        actor_user_id=user.id,
        action=f"replay.run_{run.status}",
        resource_type="replay_run",
        resource_id=str(run.id),
        metadata={
            "capsule_id": str(capsule.id),
            "reproduced_expected_error": run.reproduced_expected_error,
        },
    )
    db.commit()
    db.refresh(run)
    persisted_steps = replay_repo.list_steps_for_run(db, run.id)
    base = ReplayRunOut.model_validate(run).model_dump()
    return ReplayRunDetailOut(
        **base, steps=[ReplayStepOut.model_validate(s) for s in persisted_steps]
    )


def list_replay_runs(db: Session, *, capsule_id: uuid.UUID, user: User) -> list[ReplayRunOut]:
    capsule, _ = _require_capsule(db, capsule_id, user)
    return [
        ReplayRunOut.model_validate(r) for r in replay_repo.list_runs_for_capsule(db, capsule.id)
    ]


def get_replay_run(db: Session, *, run_id: uuid.UUID, user: User) -> ReplayRunDetailOut:
    row = replay_repo.get_run_for_user(db, run_id=run_id, user_id=user.id)
    if row is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="REPLAY_RUN_NOT_FOUND",
            message="Replay run not found.",
        )
    run = row[0]
    steps = replay_repo.list_steps_for_run(db, run.id)
    base = ReplayRunOut.model_validate(run).model_dump()
    return ReplayRunDetailOut(**base, steps=[ReplayStepOut.model_validate(s) for s in steps])


def get_replay_screenshot_bytes(
    db: Session, *, run_id: uuid.UUID, user: User, settings: Settings
) -> bytes:
    row = replay_repo.get_run_for_user(db, run_id=run_id, user_id=user.id)
    if row is None or not row[0].has_screenshot:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SCREENSHOT_NOT_FOUND",
            message="Replay screenshot not found.",
        )
    path = _screenshot_path(settings, row[0].id)
    if not path.is_file():
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SCREENSHOT_NOT_FOUND",
            message="Replay screenshot artifact is missing.",
        )
    return path.read_bytes()


def export_playwright_spec(
    db: Session, *, capsule_id: uuid.UUID, user: User, settings: Settings
) -> tuple[str, str]:
    capsule, project = _require_capsule(db, capsule_id, user)
    existing = replay_repo.get_plan_for_capsule(db, capsule.id)
    if existing is not None:
        base_url = existing.base_url
        steps = list(existing.steps_json)
        expected_sig = existing.expected_error_signature
    else:
        events = _capsule_events(db, capsule)
        base_url, _, steps, expected_sig = derive_replay_draft(
            events=events, default_origin=_default_origin(project, settings)
        )

    filename = f"reprodeck-capsule-{str(capsule.id)[:8]}.spec.ts"
    content = build_playwright_spec(
        capsule=capsule,
        plan=existing,
        base_url=base_url,
        steps=steps,
        expected_error_signature=expected_sig,
    )
    return filename, content
