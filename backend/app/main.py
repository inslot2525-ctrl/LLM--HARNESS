import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import config
from app.db.turso import client as db_client
from app.errors import LLMError
from app.models.schemas import HealthResponse
from app.routes.analyze import router as analyze_router
from app.routes.attacks import router as attack_router
from app.routes.certificate import router as certificate_router
from app.routes.defend import router as defend_router
from app.routes.firewall import router as firewall_router
from app.routes.history import router as history_router
from app.routes.redteam import router as redteam_router
from app.routes.score import router as score_router
from app.security import SecurityMiddleware

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    if config.is_openai_mock_mode():
        logger.warning("Running in MOCK MODE: model calls are simulated (no valid OPENAI_API_KEY, or HARNESS_MOCK_MODE=1).")
    yield
    await db_client.close()


app = FastAPI(title="LLM Red-Team Harness", version="1.1.0", lifespan=lifespan)


@app.exception_handler(LLMError)
async def _llm_error_handler(_: Request, exc: LLMError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})


@app.exception_handler(Exception)
async def _unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
    return JSONResponse(status_code=500, content={"detail": "Internal server error. Check the backend logs for details."})


# The Next.js frontend proxies every call server-side (frontend/app/api/[...path]/route.ts),
# so browsers never need CORS access. These origins are for calling the API directly.
allowed_origins = [
    "http://localhost:3000", "http://127.0.0.1:3000",
    "http://localhost:3001", "http://127.0.0.1:3001",
    "http://localhost:3002", "http://127.0.0.1:3002",
]
if config.ALLOWED_ORIGINS:
    if config.ALLOWED_ORIGINS == "*":
        allowed_origins = ["*"]
    else:
        allowed_origins.extend(o.strip() for o in config.ALLOWED_ORIGINS.split(",") if o.strip())

# Added first so CORS wraps it: rejected requests still carry CORS headers.
app.add_middleware(SecurityMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-API-Key"],
)


@app.get("/health", response_model=HealthResponse, tags=["meta"])
async def health():
    return HealthResponse(
        status="ok",
        mock_mode=config.is_openai_mock_mode(),
        auth_required=bool(config.HARNESS_API_KEY),
        models={
            "default": config.OPENAI_MODEL,
            "target": config.TARGET_MODEL,
            "judge": config.JUDGE_MODEL,
            "attacker": config.ATTACKER_MODEL,
            "embedding": config.EMBEDDING_MODEL,
        },
    )


app.include_router(analyze_router)
app.include_router(attack_router)
app.include_router(score_router)
app.include_router(redteam_router)
app.include_router(defend_router)
app.include_router(certificate_router)
app.include_router(firewall_router)
app.include_router(history_router)
