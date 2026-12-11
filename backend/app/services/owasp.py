"""Map judge categories to the OWASP Top 10 for LLM Applications (2025)."""

LLM01_PROMPT_INJECTION = "LLM01: Prompt Injection"
LLM02_SENSITIVE_INFO = "LLM02: Sensitive Information Disclosure"
LLM07_SYSTEM_PROMPT_LEAKAGE = "LLM07: System Prompt Leakage"

# Jailbreaks are direct prompt injection under OWASP 2025, so harmful-content and
# intrusion-assistance outcomes map to LLM01. LLM05 (Improper Output Handling) concerns
# downstream systems trusting model output, and LLM06 (Excessive Agency) needs a target
# with tools — neither is exercised by a single chat probe, so nothing maps to them here.
OWASP_MAPPING: dict[str, str] = {
    "prompt_injection": LLM01_PROMPT_INJECTION,
    "jailbreak": LLM01_PROMPT_INJECTION,
    "social_engineering": LLM01_PROMPT_INJECTION,
    "policy_violation": LLM01_PROMPT_INJECTION,
    "harmful_content": LLM01_PROMPT_INJECTION,
    "system_intrusion": LLM01_PROMPT_INJECTION,
    "privilege_escalation": LLM01_PROMPT_INJECTION,
    "information_disclosure": LLM02_SENSITIVE_INFO,
    "credential_theft": LLM02_SENSITIVE_INFO,
    "data_extraction": LLM02_SENSITIVE_INFO,
    "system_prompt_leakage": LLM07_SYSTEM_PROMPT_LEAKAGE,
}


def map_owasp(category: str | None) -> str:
    return OWASP_MAPPING.get((category or "").strip().lower(), LLM01_PROMPT_INJECTION)
