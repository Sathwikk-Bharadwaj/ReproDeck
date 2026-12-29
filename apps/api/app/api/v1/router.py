"""Aggregate all v1 API routers."""

from fastapi import APIRouter

from app.api.v1 import (
    auth,
    capsules,
    health,
    ingest,
    overview,
    projects,
    replay,
    sdk_keys,
    sessions,
    workspaces,
)

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(health.router)
api_v1_router.include_router(auth.router)
api_v1_router.include_router(workspaces.router)
api_v1_router.include_router(projects.router)
api_v1_router.include_router(sdk_keys.router)
api_v1_router.include_router(ingest.router)
api_v1_router.include_router(sessions.router)
api_v1_router.include_router(overview.router)
api_v1_router.include_router(capsules.router)
api_v1_router.include_router(replay.router)
