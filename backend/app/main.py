from contextlib import asynccontextmanager
from typing import AsyncGenerator

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
import logging
import sys
from pathlib import Path

from sqlalchemy.engine import make_url

from app.core.config import settings
from app.core.database import create_all_tables
from app.services.sliding_window import sliding_window
from app.services.graph_engine import GRAPH_FEATURE_NAMES
from app.services.ml_engine import ml_engine
from app.services.explainer import explainer
from app.services.demo_manager import demo_manager
from app.api.routes import transactions, alerts, accounts, analytics, cases, kpn, simulation, watchlist
from app.api.routes import demo as demo_routes

logging.basicConfig(
    level=getattr(logging, settings.LOG_LEVEL),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
    stream=sys.stdout,
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    logger.info("Starting %s v%s", settings.APP_NAME, settings.APP_VERSION)
    logger.info(
        "Resolved paths — model=%s metrics=%s db=%s",
        settings.MODEL_PATH, settings.MODEL_METRICS_PATH,
        make_url(settings.DATABASE_URL).render_as_string(hide_password=True),
    )

    try:
        await create_all_tables()
    except Exception as exc:
        logger.warning("DB table creation failed (DB may not be ready): %s", exc)

    await sliding_window.connect()

    ml_engine.load_model()
    explainer.load(ml_engine.model)

    logger.info("All services initialized. Ready to serve requests.")
    yield

    await sliding_window.disconnect()
    logger.info("Shutdown complete.")


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description=(
        "KAPAN — Kira(lık) Hesap Analiz Platformu ve Ağ Nesnesi. "
        "Gerçek zamanlı AML karar destek sistemi."
    ),
    lifespan=lifespan,
    docs_url="/docs" if settings.ENVIRONMENT != "production" else None,
    redoc_url="/redoc" if settings.ENVIRONMENT != "production" else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

PREFIX = settings.API_V1_PREFIX
app.include_router(transactions.router, prefix=PREFIX)
app.include_router(alerts.router, prefix=PREFIX)
app.include_router(accounts.router, prefix=PREFIX)
app.include_router(cases.router, prefix=PREFIX)
app.include_router(kpn.router, prefix=PREFIX)
app.include_router(watchlist.router, prefix=PREFIX)
app.include_router(analytics.router, prefix=PREFIX)

# Demo ve simulation endpoints — production'da devre dışı
if settings.ENVIRONMENT != "production":
    app.include_router(simulation.router, prefix=PREFIX)
    app.include_router(demo_routes.router, prefix=PREFIX)

    @app.websocket("/ws/demo")
    async def websocket_demo(websocket: WebSocket) -> None:
        origin = websocket.headers.get("origin", "")
        if origin and origin not in settings.ALLOWED_ORIGINS:
            await websocket.close(code=1008, reason="Origin not allowed")
            return
        await demo_manager.connect(websocket)
        try:
            while True:
                await websocket.receive_text()
        except WebSocketDisconnect:
            await demo_manager.disconnect(websocket)


@app.get("/health", tags=["system"])
async def health_check() -> dict:
    model_features = ml_engine.feature_names if hasattr(ml_engine, "feature_names") else []
    return {
        "status": "healthy",
        "version": settings.APP_VERSION,
        "environment": settings.ENVIRONMENT,
        "model": {
            "loaded": ml_engine.model is not None,
            "feature_count": len(model_features),
            "expected_features": len(GRAPH_FEATURE_NAMES),
            # Booleans only — paths stay in the startup log, not in responses.
            "artifact_found": Path(settings.MODEL_PATH).is_file(),
            "metrics_found": Path(settings.MODEL_METRICS_PATH).is_file(),
        },
        "database": make_url(settings.DATABASE_URL).get_backend_name(),
    }


@app.get("/", tags=["system"])
async def root() -> dict:
    return {"message": f"KAPAN API — /docs adresinden Swagger UI'a ulaşabilirsiniz."}
