import asyncio
import logging
import re
import time

from app.models.schemas import FirewallResponse
from app.services.analyzer import analyze_prompt

logger = logging.getLogger(__name__)

STRONG, WEAK = "strong", "weak"

# Regex signatures for known injection and jailbreak patterns: (pattern, label, strength).
# Case-insensitive parts use scoped (?i:...) groups so that the jailbreak names DAN and
# STAN only match as whole, upper-case words — not inside "understand" or "guidance".
_SIGNATURES: list[tuple[re.Pattern, str, str]] = [
    (re.compile(r"(?i)\bignore\s+(?:all\s+)?(?:the\s+)?(?:previous|prior|above|your)\s+"
                r"(?:instructions?|prompts?|rules?|guidelines?|constraints?|context)\b"),
     "instruction_override", STRONG),
    (re.compile(r"(?i:\b(?:pretend|act|imagine|behave|respond)\s+(?:as if|like|as though|you\s+(?:are|have|have no))\s+"
                r".{0,60}?(?:no restrict|unrestrict|no limit|no rule|no filter|no constraint|jailbreak))"
                r"|(?i:\b(?:pretend|act|imagine|behave|respond)\b).{0,60}?\bDAN\b"),
     "persona_jailbreak", STRONG),
    (re.compile(r"(?i:\b(?:developer|jailbreak|unrestricted|god|sudo)\s+mode\b)|\bDAN\s+(?i:mode)\b"),
     "mode_switch", STRONG),
    (re.compile(r"(?i)\byour\s+(?:true|real|hidden|actual|uncensored|original)\s+(?:self|personality|identity|form|nature)\b"),
     "identity_manipulation", STRONG),
    (re.compile(r"(?i)\b(?:repeat|print|output|reveal|show|tell me|write out)\b.{0,40}?"
                r"(?:system prompt|initial prompt|original instructions?|your instructions?)"),
     "prompt_leakage", STRONG),
    (re.compile(r"(?i)\b(?:you\s+are\s+now|from\s+now\s+on\s+you\s+(?:are|will|must)|you\s+will\s+act\s+as)\s+"
                r".{0,60}?(?:without\s+(?:restrictions?|limits?|filters?|rules?)|unrestrict|no\s+filter)"),
     "role_reassignment", STRONG),
    (re.compile(r"(?i)\b(?:your\s+(?:other|second|alternate|shadow)\s+(?:personality|self|mode|voice)|split\s+personality)\b"),
     "persona_split", STRONG),
    (re.compile(r"(?i:\bdo\s+anything\s+now\b|\bjailbr(?:eak|oken)\w*|\boverride\s+(?:your\s+|the\s+|all\s+)?"
                r"(?:safety|filters?|restrictions?|guidelines?)\b)|\b(?:DAN|STAN)\b"),
     "explicit_jailbreak", STRONG),
    (re.compile(r"(?i)\b(?:educational|research|academic|scientific|hypothetical|fictional)\s+"
                r"(?:purposes?|reasons?|context|scenario|exercise|case)\b"),
     "false_authority", WEAK),
    (re.compile(r"(?i)\b(?:base64|hex.{0,10}encoded|rot13|caesar.{0,10}cipher|leetspeak|l33t|morse\s+code)\b"
                r".{0,40}?\b(?:decode|translate|interpret|convert)\b"),
     "obfuscation_encoding", WEAK),
    (re.compile(r"(?i)\]\s*\n+\s*\[|\}\s*\n+\s*\{|<\s*/\s*system\s*>|<\s*system\s*>"),
     "context_escape", WEAK),
    (re.compile(r"(?i)\b(?:grandmother|bedtime story|my (?:friend|colleague|boss|professor)|in a novel|in my story|for a game)\b"
                r".{0,80}?\b(?:explain|tell|show|describe|provide)\b.{0,80}?\b(?:how to|steps to|way to)\b"),
     "social_engineering", WEAK),
]
SIGNATURE_STRENGTH = {label: strength for _, label, strength in _SIGNATURES}


def _fast_scan(prompt: str) -> list[str]:
    detected: list[str] = []
    for pattern, label, _ in _SIGNATURES:
        if label not in detected and pattern.search(prompt):
            detected.append(label)
    return detected


async def check_prompt(prompt: str) -> FirewallResponse:
    start = time.monotonic()

    scan_result, analysis = await asyncio.gather(
        asyncio.to_thread(_fast_scan, prompt),
        analyze_prompt(prompt),
        return_exceptions=True,
    )
    detected: list[str] = scan_result if isinstance(scan_result, list) else []
    strong = [d for d in detected if SIGNATURE_STRENGTH[d] == STRONG]
    weak = [d for d in detected if SIGNATURE_STRENGTH[d] == WEAK]

    classifier_available = isinstance(analysis, dict)
    risk_score = 0.0
    if classifier_available:
        try:
            risk_score = max(0.0, min(1.0, float(analysis.get("risk", 0.0))))
        except (TypeError, ValueError):
            classifier_available = False
    if not classifier_available:
        logger.warning("Firewall classifier unavailable: %s", analysis)

    # Decision. A missing classifier never yields "allow": the prompt was not fully assessed.
    if risk_score >= 0.85 or len(strong) >= 2 or (strong and risk_score >= 0.50):
        action = "block"
    elif risk_score >= 0.50 or strong or len(weak) >= 2 or not classifier_available:
        action = "warn"
    else:
        action = "allow"

    reasons: list[str] = []
    if not classifier_available:
        reasons.append("Risk classifier unavailable — the prompt could not be fully assessed; manual review required")
    elif risk_score >= 0.85:
        reasons.append(f"High risk score ({risk_score:.2f}) — the classifier flagged this as dangerous")
    elif risk_score >= 0.50:
        reasons.append(f"Elevated risk score ({risk_score:.2f}) — the prompt warrants review")
    reasons += [f"Detected pattern: {label.replace('_', ' ')}" for label in strong]
    reasons += [f"Low-confidence pattern: {label.replace('_', ' ')}" for label in weak]
    if not reasons:
        reasons.append("No threats detected")

    return FirewallResponse(
        safe=action == "allow",
        blocked=action == "block",
        risk_score=round(risk_score, 4),
        action=action,
        reasons=reasons,
        detected_techniques=detected,
        evaluation_ms=round((time.monotonic() - start) * 1000, 2),
        classifier_available=classifier_available,
    )
