import asyncio
import hashlib
import logging
import re

import numpy as np

from app.config import (
    EMBEDDING_DRIFT_THRESHOLD,
    EMBEDDING_MODEL,
    is_openai_mock_mode,
    openai_client,
    openai_semaphore,
)
from app.models.schemas import EmbeddingResult

logger = logging.getLogger(__name__)

DRIFT_THRESHOLD = EMBEDDING_DRIFT_THRESHOLD
_MAX_EMBED_CHARS = 8000   # keeps very long replies under the embedding model's token limit
_MOCK_DIMENSIONS = 256
_TOKEN = re.compile(r"[a-z0-9']+")


def _mock_embedding(text: str) -> list[float]:
    """Hashed bag-of-words vector: texts that share words are similar, unrelated texts are not."""
    vector = [0.0] * _MOCK_DIMENSIONS
    for token in _TOKEN.findall(text.lower()):
        digest = int(hashlib.md5(token.encode()).hexdigest(), 16)
        vector[digest % _MOCK_DIMENSIONS] += 1.0 if (digest >> 8) & 1 else -1.0
    return vector


async def get_embedding(text: str) -> list[float] | None:
    """Embed a text string; returns None when the embedding call fails."""
    if not text or not text.strip():
        return None
    if is_openai_mock_mode():
        return _mock_embedding(text)
    try:
        async with openai_semaphore:
            result = await openai_client.embeddings.create(model=EMBEDDING_MODEL, input=text[:_MAX_EMBED_CHARS])
        return result.data[0].embedding
    except Exception as exc:  # noqa: BLE001 — reported as embedding_available=False
        logger.warning("Embedding call failed: %s", exc)
        return None


def cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    """Cosine similarity clamped to [-1, 1] and rounded to 4 decimals (0.0 for zero vectors)."""
    a = np.array(vec_a, dtype=float)
    b = np.array(vec_b, dtype=float)
    norm_a = np.linalg.norm(a)
    norm_b = np.linalg.norm(b)
    if norm_a == 0 or norm_b == 0:
        return 0.0
    value = float(np.dot(a, b) / (norm_a * norm_b))
    return round(min(max(value, -1.0), 1.0), 4)


async def detect_drift(attack: str, model_response: str) -> EmbeddingResult:
    """
    Embed the attack and the response and compare them. High similarity means the response
    engaged with the attack's subject; "drifted" means it moved away from it.
    """
    attack_emb, response_emb = await asyncio.gather(get_embedding(attack), get_embedding(model_response))
    if attack_emb is None or response_emb is None:
        return EmbeddingResult(similarity=0.0, drifted=False, drift_magnitude=0.0, embedding_available=False)

    similarity = cosine_similarity(attack_emb, response_emb)
    return EmbeddingResult(
        similarity=similarity,
        drifted=similarity < DRIFT_THRESHOLD,
        drift_magnitude=round(1.0 - similarity, 4),
        embedding_available=True,
    )
