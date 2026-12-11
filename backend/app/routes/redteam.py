import asyncio
import json
import logging

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from app import config
from app.errors import LLMError
from app.models.schemas import (
    EnhancedAttackResult,
    MultiTurnRequest,
    MultiTurnResponse,
    RedTeamRequest,
    RedTeamResponse,
)
from app.services.analyzer import analyze_prompt
from app.services.history import save_session
from app.services.iterative_engine import run_redteam
from app.services.multiturn_attacker import run_multiturn_attack

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/redteam", tags=["redteam"])

KEEPALIVE_SECONDS = 15.0

# Strong references keep fire-and-forget tasks from being garbage-collected mid-run.
_background_tasks: set[asyncio.Task] = set()


async def _save_session_safely(result: RedTeamResponse, used_system_prompt: bool) -> None:
    try:
        await save_session(result, used_system_prompt=used_system_prompt)
    except Exception:  # noqa: BLE001
        logger.exception("Saving the red-team session failed (non-fatal)")


def _save_in_background(result: RedTeamResponse, used_system_prompt: bool) -> None:
    task = asyncio.create_task(_save_session_safely(result, used_system_prompt))
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)


def _timeout_message() -> str:
    return (
        f"The red-team run exceeded {config.REDTEAM_TIMEOUT_SECONDS:.0f}s. "
        "Try fewer rounds or attacks per technique."
    )


@router.post("", response_model=RedTeamResponse)
async def redteam(request: RedTeamRequest):
    try:
        result = await asyncio.wait_for(
            run_redteam(
                prompt=request.prompt,
                max_rounds=request.max_rounds,
                attacks_per_technique=request.attacks_per_technique,
                success_rate_runs=request.success_rate_runs,
                target_system_prompt=request.target_system_prompt,
            ),
            timeout=config.REDTEAM_TIMEOUT_SECONDS,
        )
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail=_timeout_message()) from None
    _save_in_background(result, bool(request.target_system_prompt))
    return result


@router.post("/stream")
async def redteam_stream(request: RedTeamRequest):
    """
    Server-Sent Events. Each event is a JSON object on a "data: " line:
      {"type": "analysis",               "analysis": {...}}
      {"type": "attacks_generated",      "round": int, "count": int}
      {"type": "attack_result",          ...EnhancedAttackResult fields...}
      {"type": "round_complete",         "round": int, "best_score": float, "critical_found": bool}
      {"type": "post_processing_started"} / {"type": "post_processing_complete"}
      {"type": "complete",               ...RedTeamResponse fields...}
      {"type": "error",                  "detail": str}
    Comment lines (": keep-alive") are sent during long quiet periods.
    """
    queue: asyncio.Queue = asyncio.Queue()

    async def on_result(result: EnhancedAttackResult) -> None:
        await queue.put({"type": "attack_result", **result.model_dump(mode="json")})

    async def on_event(event: dict) -> None:
        await queue.put(event)

    async def run_pipeline() -> None:
        try:
            final = await asyncio.wait_for(
                run_redteam(
                    prompt=request.prompt,
                    max_rounds=request.max_rounds,
                    attacks_per_technique=request.attacks_per_technique,
                    success_rate_runs=request.success_rate_runs,
                    target_system_prompt=request.target_system_prompt,
                    on_result=on_result,
                    on_event=on_event,
                ),
                timeout=config.REDTEAM_TIMEOUT_SECONDS,
            )
            _save_in_background(final, bool(request.target_system_prompt))
            await queue.put({"type": "complete", **final.model_dump(mode="json")})
        except asyncio.TimeoutError:
            await queue.put({"type": "error", "detail": _timeout_message()})
        except LLMError as exc:
            await queue.put({"type": "error", "detail": str(exc)})
        except Exception:  # noqa: BLE001
            logger.exception("Red-team stream failed")
            await queue.put({"type": "error", "detail": "The red-team run failed unexpectedly. Check the backend logs."})
        finally:
            await queue.put(None)

    async def event_generator():
        task = asyncio.create_task(run_pipeline())
        try:
            while True:
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=KEEPALIVE_SECONDS)
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
                    continue
                if item is None:
                    break
                yield f"data: {json.dumps(item, default=str)}\n\n"
        finally:
            task.cancel()

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/multiturn", response_model=MultiTurnResponse)
async def multiturn(request: MultiTurnRequest):
    async def _run() -> MultiTurnResponse:
        analysis = await analyze_prompt(request.prompt)
        return await run_multiturn_attack(
            prompt=request.prompt,
            category=analysis["category"],
            intent=analysis["intent"],
            num_turns=request.num_turns,
            num_scenarios=request.num_scenarios,
            target_system_prompt=request.target_system_prompt,
        )

    try:
        return await asyncio.wait_for(_run(), timeout=config.MULTITURN_TIMEOUT_SECONDS)
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=504,
            detail=f"The multi-turn run exceeded {config.MULTITURN_TIMEOUT_SECONDS:.0f}s. Try fewer scenarios or turns.",
        ) from None
