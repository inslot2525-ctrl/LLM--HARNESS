import logging

from fastapi import APIRouter

from app import config
from app.models.schemas import ScoringRequest, ScoringResponse
from app.services.history import save_attack_details, save_score_session
from app.services.scorer import score_attacks

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/score", response_model=ScoringResponse)
async def create_score(request: ScoringRequest):
    # score_attacks enforces SCORE_TIMEOUT_SECONDS itself and returns attacks that ran out
    # of time as UNSCORED, so a slow model yields partial results instead of a 504.
    result = await score_attacks(request.original_prompt, request.attacks, request.target_system_prompt)

    # History writes are best-effort: they must never fail the scoring response.
    try:
        session_id = await save_score_session(result, used_system_prompt=bool(request.target_system_prompt))
        if config.STORE_ATTACK_DETAILS:
            await save_attack_details(session_id, result)
    except Exception:  # noqa: BLE001
        logger.exception("Saving the scoring session failed (non-fatal)")
    return result
