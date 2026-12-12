"""FastAPI application entry point."""

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings
from app.routers.admin.auth import router as admin_auth_router
from app.routers.auth import router as auth_router
from app.routers.health import api_router, router as health_router
from app.routers.locations import router as locations_router
from app.routers.restaurants import router as restaurants_router
from app.routers.features import router as features_router
from app.routers.social import router as social_router
from app.routers.friends import router as friends_router
from app.routers.lineup import router as lineup_router
from app.routers.notifications import router as notifications_router
from app.services.notification_scheduler import notification_scheduler_loop
from app.services.live_location_scheduler import live_location_expiration_loop


@asynccontextmanager
async def lifespan(_app: FastAPI):
    tasks = [asyncio.create_task(live_location_expiration_loop(), name="hackstage-live-location-expiry")]
    if settings.notification_scheduler_enabled:
        tasks.append(asyncio.create_task(notification_scheduler_loop(), name="hackstage-notification-scheduler"))
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        for task in tasks:
            try:
                await task
            except asyncio.CancelledError:
                pass

app = FastAPI(
    title="HACKSTAGE API",
    version="1.0.0",
    description="Festival Management Platform API",
    debug=settings.debug and settings.app_env.lower() == "development",
    docs_url="/docs" if settings.app_env.lower() == "development" else None,
    redoc_url="/redoc" if settings.app_env.lower() == "development" else None,
    openapi_url="/openapi.json" if settings.app_env.lower() == "development" else None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.exception_handler(StarletteHTTPException)
async def handle_http_error(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
    code = {
        401: "AUTHENTICATION_ERROR",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        409: "CONFLICT",
        429: "RATE_LIMITED",
    }.get(exc.status_code, "HTTP_ERROR")
    message = exc.detail if isinstance(exc.detail, str) else "Request failed"
    return JSONResponse(
        status_code=exc.status_code,
        headers=exc.headers,
        content={"success": False, "error": {"code": code, "message": message, "details": []}},
    )


@app.exception_handler(RequestValidationError)
async def handle_validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
    details = [
        {
            "field": ".".join(str(part) for part in error.get("loc", ())),
            "message": error.get("msg", "Invalid value"),
            "type": error.get("type", "validation_error"),
        }
        for error in exc.errors()
    ]
    return JSONResponse(
        status_code=422,
        content={
            "success": False,
            "error": {"code": "VALIDATION_ERROR", "message": "Invalid request", "details": details},
        },
    )

app.include_router(health_router)
app.include_router(api_router, prefix=settings.api_v1_prefix)
app.include_router(auth_router, prefix=settings.api_v1_prefix)
app.include_router(admin_auth_router, prefix=settings.api_v1_prefix)
app.include_router(locations_router, prefix=settings.api_v1_prefix)
app.include_router(restaurants_router, prefix=settings.api_v1_prefix)
app.include_router(features_router, prefix=settings.api_v1_prefix)
app.include_router(social_router, prefix=settings.api_v1_prefix)
app.include_router(friends_router, prefix=settings.api_v1_prefix)
app.include_router(lineup_router, prefix=settings.api_v1_prefix)
app.include_router(notifications_router, prefix=settings.api_v1_prefix)
