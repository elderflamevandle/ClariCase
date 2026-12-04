"""router FastAPI application factory."""
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from claricase_platform_shared.logging import configure_logging
from claricase_platform_shared.telemetry import setup_observability

from router.admin import router as admin_router
from router.config import get_settings
from router.routes import router as http_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    configure_logging(settings.service_name)
    app.state.settings = settings
    app.state.http = httpx.AsyncClient()
    try:
        yield
    finally:
        await app.state.http.aclose()


def create_app() -> FastAPI:
    app = FastAPI(title="router", lifespan=lifespan)
    cors_origins = [
        origin.strip().rstrip("/")
        for origin in get_settings().cors_origins.split(",")
        if origin.strip()
    ]
    if cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=cors_origins,
            allow_methods=["GET", "POST"],
            allow_headers=["Authorization", "Content-Type"],
            expose_headers=[
                "X-ClariCase-Served-By",
                "x-routing-scenario",
                "x-missing-models",
            ],
        )
    setup_observability(app, service_name="router")
    app.include_router(http_router)
    app.include_router(admin_router)
    return app


app = create_app()
