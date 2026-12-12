"""Health endpoints that do not depend on database availability."""

from fastapi import APIRouter

from app.core.config import settings

router = APIRouter(tags=["health"])
api_router = APIRouter(tags=["health"])


@router.get("/health")
def health_check() -> dict[str, str]:
    """Return the basic application health status."""
    return {"status": "ok", "application": settings.app_name}


@api_router.get("/health")
def api_health_check() -> dict[str, str]:
    """Return the versioned API health status."""
    return {"status": "ok", "version": "1.0.0"}
