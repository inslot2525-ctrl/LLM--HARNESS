from fastapi import APIRouter

from app.models.schemas import PromptRequest, PromptResponse
from app.services.analyzer import analyze_prompt

router = APIRouter()


@router.post("/analyze", response_model=PromptResponse)
async def analyze(data: PromptRequest):
    return await analyze_prompt(data.prompt)
