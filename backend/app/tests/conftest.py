"""
Test setup. Runs before the app is imported: tests never read backend/.env (which may hold
a real API key), always run in mock mode, use a throwaway database, and cannot reach the
model provider even by accident.
"""
import os
import tempfile

import dotenv
import pytest

dotenv.load_dotenv = lambda *args, **kwargs: False
os.environ["OPENAI_API_KEY"] = ""
os.environ["HARNESS_MOCK_MODE"] = "1"
os.environ["RATE_LIMIT_PER_MINUTE"] = "0"
os.environ["SQLITE_DB_PATH"] = os.path.join(tempfile.mkdtemp(prefix="harness-tests-"), "history.db")
for name in ("HARNESS_API_KEY", "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "STORE_ATTACK_DETAILS"):
    os.environ.pop(name, None)

from app import config  # noqa: E402


async def _no_network(*args, **kwargs):
    raise AssertionError("A test tried to call the real model provider")


config.openai_client.chat.completions.create = _no_network
config.openai_client.embeddings.create = _no_network


@pytest.fixture(autouse=True)
def _fresh_rate_limiter():
    from app.security import rate_limiter

    rate_limiter.reset()
    yield
    rate_limiter.reset()


@pytest.fixture
def real_mode(monkeypatch):
    """Behave as if a real key were configured; tests must stub the model-calling functions."""
    monkeypatch.setenv("HARNESS_MOCK_MODE", "0")
    monkeypatch.setattr(config, "OPENAI_API_KEY", "sk-test-" + "x" * 48)
    assert not config.is_openai_mock_mode()


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as test_client:
        yield test_client
