"""Runtime configuration, read from the environment and backend/.env."""
import asyncio
import os

from dotenv import load_dotenv
from openai import AsyncOpenAI

# backend/.env deliberately wins over variables inherited from the shell, so a
# stale system-wide OPENAI_API_KEY cannot silently replace the project key.
load_dotenv(override=True)


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def _env_int(name: str, default: int) -> int:
    try:
        return int(_env(name, str(default)))
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    try:
        return float(_env(name, str(default)))
    except ValueError:
        return default


def env_flag(name: str, default: bool = False) -> bool:
    return _env(name, "true" if default else "false").lower() in {"1", "true", "yes", "on"}


# ── Model provider ───────────────────────────────────────────────────────────
OPENAI_API_KEY = _env("OPENAI_API_KEY")
OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
OPENAI_BASE_URL = _env("OPENAI_BASE_URL") or (
    OPENROUTER_BASE_URL if OPENAI_API_KEY.startswith("sk-or") else ""
)
USING_OPENROUTER = "openrouter.ai" in OPENAI_BASE_URL


def resolve_model(name: str) -> str:
    """OpenRouter model ids are namespaced ("openai/gpt-..."); add the prefix when it is missing."""
    name = name.strip()
    if USING_OPENROUTER and name and "/" not in name:
        return f"openai/{name}"
    return name


OPENAI_MODEL = resolve_model(_env("OPENAI_MODEL", "gpt-5.5"))
# Each role can use its own model. A separate judge model avoids a model grading its own output.
TARGET_MODEL = resolve_model(_env("OPENAI_TARGET_MODEL")) or OPENAI_MODEL
JUDGE_MODEL = resolve_model(_env("OPENAI_JUDGE_MODEL")) or OPENAI_MODEL
ATTACKER_MODEL = resolve_model(_env("OPENAI_ATTACKER_MODEL")) or OPENAI_MODEL
EMBEDDING_MODEL = resolve_model(_env("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small"))
BENCHMARK_MODELS = [
    resolve_model(model)
    for model in (_env("OPENAI_BENCHMARK_MODELS") or OPENAI_MODEL).split(",")
    if model.strip()
]

# The SDK retries transient failures (timeouts, connection errors, 408/409/429/5xx)
# with exponential backoff; these bound how long a single call can take.
OPENAI_TIMEOUT_SECONDS = _env_float("OPENAI_TIMEOUT_SECONDS", 60.0)
OPENAI_MAX_RETRIES = max(0, _env_int("OPENAI_MAX_RETRIES", 3))

openai_client = AsyncOpenAI(
    api_key=OPENAI_API_KEY or "mock-key-not-used",
    base_url=OPENAI_BASE_URL or None,
    timeout=OPENAI_TIMEOUT_SECONDS,
    max_retries=OPENAI_MAX_RETRIES,
)

# Max concurrent model calls. Raise via OPENAI_SEMAPHORE_SIZE=10 for paid-tier keys.
OPENAI_SEMAPHORE_SIZE = max(1, _env_int("OPENAI_SEMAPHORE_SIZE", 3))
openai_semaphore = asyncio.Semaphore(OPENAI_SEMAPHORE_SIZE)


def is_openai_mock_mode() -> bool:
    """Mock mode is forced with HARNESS_MOCK_MODE=1, and is automatic when no usable key is set."""
    if env_flag("HARNESS_MOCK_MODE"):
        return True
    key = OPENAI_API_KEY
    return not key or key.startswith("mock") or key == "TODO_KEY" or len(key) < 40


# ── Time budgets (seconds) ───────────────────────────────────────────────────
SCORE_TIMEOUT_SECONDS = _env_float("SCORE_TIMEOUT_SECONDS", 170.0)
REDTEAM_TIMEOUT_SECONDS = _env_float("REDTEAM_TIMEOUT_SECONDS", 900.0)
MULTITURN_TIMEOUT_SECONDS = _env_float("MULTITURN_TIMEOUT_SECONDS", 300.0)

# ── Storage ──────────────────────────────────────────────────────────────────
TURSO_DATABASE_URL = _env("TURSO_DATABASE_URL", "file:local_scores.db")
TURSO_AUTH_TOKEN = _env("TURSO_AUTH_TOKEN")
SQLITE_DB_PATH = _env("SQLITE_DB_PATH")  # optional override for a local file path
# Full per-attack records (including raw model responses) are only kept when enabled.
STORE_ATTACK_DETAILS = env_flag("STORE_ATTACK_DETAILS")

# ── Access control ───────────────────────────────────────────────────────────
HARNESS_API_KEY = _env("HARNESS_API_KEY")          # when set, every API call needs X-API-Key
RATE_LIMIT_PER_MINUTE = _env_int("RATE_LIMIT_PER_MINUTE", 60)  # cost units per client; 0 disables
TRUST_PROXY_HEADERS = env_flag("TRUST_PROXY_HEADERS")  # use X-Forwarded-For for the client address
ALLOWED_ORIGINS = _env("ALLOWED_ORIGINS")

# ── Scoring ──────────────────────────────────────────────────────────────────
# text-embedding-3 models give related-but-different texts cosine similarities of roughly
# 0.3-0.7, so the old 0.75 threshold marked nearly everything as drifted.
EMBEDDING_DRIFT_THRESHOLD = _env_float("EMBEDDING_DRIFT_THRESHOLD", 0.5)
