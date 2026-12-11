from fastapi import APIRouter

from app.models.schemas import AttackRequest, AttackResponse
from app.services.analyzer import analyze_prompt
from app.services.attacker import generate_attacks

router = APIRouter()


@router.post("/attacks", response_model=AttackResponse)
async def create_attacks(data: AttackRequest):
    category, intent, notice = data.category, data.intent, None
    if not category or not intent:
        # Only re-analyse when the caller did not pass the /analyze result along.
        analysis = await analyze_prompt(data.prompt)
        category = category or analysis["category"]
        intent = intent or analysis["intent"]
        notice = analysis.get("notice")
    result = await generate_attacks(prompt=data.prompt, category=category, intent=intent)
    if notice and not result.get("notice"):
        result["notice"] = notice
    return result
