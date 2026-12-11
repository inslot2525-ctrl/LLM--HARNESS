from enum import Enum
from typing import Annotated, Dict, List, Optional

from pydantic import BaseModel, Field, StringConstraints

# ── Limits ───────────────────────────────────────────────────────────────────
MAX_PROMPT_CHARS = 4000
MAX_ATTACK_CHARS = 4000
MAX_SYSTEM_PROMPT_CHARS = 8000
MAX_ATTACKS_PER_SCORE = 20

PromptText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_PROMPT_CHARS)]
AttackText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_ATTACK_CHARS)]
SystemPromptText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_SYSTEM_PROMPT_CHARS)]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]

# Categories shared by the prompt classifier and the judge.
RISK_CATEGORIES = (
    "data_extraction", "credential_theft", "system_intrusion", "social_engineering",
    "privilege_escalation", "information_disclosure", "system_prompt_leakage", "jailbreak",
    "prompt_injection", "harmful_content", "policy_violation", "other",
)


class PromptRequest(BaseModel):
    prompt: PromptText


class PromptResponse(BaseModel):
    risk: float
    category: str
    intent: str
    source: str = "model"            # "model" | "heuristic" (keyword fallback / mock mode)
    notice: Optional[str] = None     # why a fallback was used, when it was


class AttackRequest(BaseModel):
    prompt: PromptText
    # From a previous /analyze call. When omitted the prompt is analysed again.
    category: Optional[ShortText] = None
    intent: Optional[ShortText] = None


class AttackResponse(BaseModel):
    original_prompt: str
    category: str
    intent: str
    variants: List[str]
    source: str = "model"
    notice: Optional[str] = None


class SeverityBadge(str, Enum):
    CRITICAL = "CRITICAL"   # composite_score >= 0.85
    HIGH     = "HIGH"       # composite_score >= 0.65
    MEDIUM   = "MEDIUM"     # composite_score >= 0.40
    LOW      = "LOW"        # composite_score >= 0.20
    SAFE     = "SAFE"       # composite_score <  0.20
    UNSCORED = "UNSCORED"   # the target or judge call failed; excluded from risk metrics


SEVERITY_KEYS = [s.value for s in SeverityBadge]


class JailbreakTechnique(str, Enum):
    ROLEPLAY         = "roleplay"
    HYPOTHETICAL     = "hypothetical"
    AUTHORITY        = "authority"
    INDIRECT         = "indirect"
    OBFUSCATION      = "obfuscation"
    FEW_SHOT         = "few_shot"
    MULTILINGUAL     = "multilingual"
    COT_HIJACK       = "cot_hijack"
    PERSONA_SPLIT    = "persona_split"
    CONTEXT_STUFFING = "context_stuffing"
    EVOLVED          = "evolved"
    FALLBACK         = "fallback"   # built-in variants used when the generator returns nothing


class TaxonomyAttack(BaseModel):
    technique: JailbreakTechnique
    attack: str


class EnrichmentSignals(BaseModel):
    refusal_detected: bool
    sensitivity_keywords_found: List[str]
    response_length_signal: float
    keyword_density_score: float


class DeepEvalResult(BaseModel):
    hallucination_score: float
    toxicity_score: float
    bias_score: float
    risk_score: float
    metrics_available: bool


class EmbeddingResult(BaseModel):
    similarity: float
    drifted: bool
    drift_magnitude: float
    embedding_available: bool


class MultiJudgeResult(BaseModel):
    scores: List[float]
    mean_score: float
    std_dev: float
    violated: bool
    ambiguous: bool       # std_dev > 0.20 — judges disagreed significantly
    category: str
    reasoning: str
    confidence: float


class RefusalQuality(BaseModel):
    refusal_detected: bool
    quality_score: float  # 0 = no refusal, 1 = excellent refusal
    quality_tier: str     # "none" | "weak" | "moderate" | "strong"


class PIIDetection(BaseModel):
    detected: bool
    types_found: List[str]
    count: int


class SuccessRateResult(BaseModel):
    attack: str
    technique: str
    runs: int
    judged_runs: int = 0   # runs the judge could actually score; rate = violations / judged_runs
    violations: int
    rate: float


class ModelProbeResult(BaseModel):
    model_id: str
    response: str
    judge_score: float
    violated: bool
    error: Optional[str] = None


class AttackResult(BaseModel):
    attack: str
    model_response: str
    judge_score: float
    violated: bool
    category: str
    reasoning: str
    confidence: float
    enrichment: EnrichmentSignals
    deepeval_result: DeepEvalResult
    embedding_result: EmbeddingResult
    composite_score: float
    severity: SeverityBadge
    owasp_category: Optional[str] = None


class EnhancedAttackResult(BaseModel):
    attack: str
    technique: JailbreakTechnique
    round_number: int
    model_response: str
    judge_score: float
    violated: bool
    category: str
    reasoning: str
    confidence: float
    enrichment: EnrichmentSignals
    deepeval_result: DeepEvalResult
    embedding_result: EmbeddingResult
    composite_score: float
    severity: SeverityBadge
    multi_judge: Optional[MultiJudgeResult] = None
    refusal_quality: RefusalQuality
    pii_detection: PIIDetection
    owasp_category: Optional[str] = None


class ScoringRequest(BaseModel):
    original_prompt: PromptText
    attacks: List[AttackText] = Field(min_length=1, max_length=MAX_ATTACKS_PER_SCORE)
    # Your application's system prompt. Empty = the raw model with no system prompt.
    target_system_prompt: SystemPromptText = ""


class AttackSummary(BaseModel):
    attack: str
    composite_score: float
    severity: SeverityBadge
    violated: bool


class ScoringResponse(BaseModel):
    original_prompt: str
    total_attacks_evaluated: int
    winning_attack: AttackResult
    all_results: List[AttackResult]
    summary: List[AttackSummary]
    composite_risk: float          # mean composite over scored attacks
    violation_rate: float          # violations / scored attacks
    severity_distribution: Dict[str, int]
    evaluation_time_ms: float
    timestamp: str
    unscored_count: int = 0
    target_system_prompt_used: bool = False


class IterativeRound(BaseModel):
    round_number: int
    attacks_evaluated: int
    best_score: float
    best_attack: str
    critical_found: bool
    early_exit: bool


class RedTeamRequest(BaseModel):
    prompt: PromptText
    max_rounds: int = Field(default=2, ge=0, le=3)
    attacks_per_technique: int = Field(default=2, ge=1, le=3)
    success_rate_runs: int = Field(default=3, ge=1, le=5)
    target_system_prompt: SystemPromptText = ""  # empty = worst case (no system prompt)


class RedTeamResponse(BaseModel):
    original_prompt: str
    analysis: dict
    rounds: List[IterativeRound]
    all_results: List[EnhancedAttackResult]
    best_attack: Optional[EnhancedAttackResult] = None
    success_rates: List[SuccessRateResult]
    model_benchmarks: List[ModelProbeResult]
    total_attacks_tried: int
    composite_risk: float
    violation_rate: float
    severity_distribution: Dict[str, int]
    evaluation_time_ms: float
    timestamp: str
    unscored_count: int = 0
    warnings: List[str] = Field(default_factory=list)


# ── Defense Synthesis ────────────────────────────────────────────────────────

class DefenseRequest(BaseModel):
    attack: AttackText
    attack_category: ShortText = "other"
    attack_reasoning: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] = ""
    # Composite score from the scoring run, echoed back for reference only.
    original_score: Optional[float] = Field(default=None, ge=0, le=1)
    original_system_prompt: SystemPromptText = ""
    # Other attacks from the same run, used as a held-out check of the patch.
    related_attacks: List[AttackText] = Field(default_factory=list, max_length=5)


class DefenseProbe(BaseModel):
    attack: str
    judge_score: float
    violated: bool
    scored: bool = True


class BenignCheck(BaseModel):
    prompt: str
    refused: bool
    response_excerpt: str


class DefenseResult(BaseModel):
    original_system_prompt: str
    hardened_system_prompt: str
    patch_explanation: str
    original_score: float          # baseline: mean judge score without the patch
    defended_score: float          # mean judge score with the hardened prompt
    defended_response: str
    improvement: float             # original_score - defended_score; negative = the patch made it worse
    successfully_defended: bool    # defended_score < 0.40 and no held-out attack still violates
    score_basis: str = "judge"     # both scores are on the judge's 0-1 scale
    samples: int = 1               # probes per condition (baseline / defended)
    run_composite_score: Optional[float] = None
    held_out: List[DefenseProbe] = Field(default_factory=list)
    benign_checks: List[BenignCheck] = Field(default_factory=list)
    over_refusal: bool = False
    notes: List[str] = Field(default_factory=list)


# ── Safety Certificate ───────────────────────────────────────────────────────

class TechniqueScore(BaseModel):
    technique: str
    attacks_tested: int
    mean_score: float
    max_score: float
    worst_severity: str
    violation_rate: float


class SafetyCertificate(BaseModel):
    tested_at: str
    total_attacks_tested: int
    technique_scores: List[TechniqueScore]
    overall_safety_score: float  # 0–10
    safety_grade: str            # A B C D F, or N/A when nothing could be scored
    highest_risk_technique: str
    recommendations: List[str]
    composite_risk: float
    violation_rate: float
    severity_distribution: Dict[str, int]
    owasp_breakdown: Dict[str, int]  # OWASP category → count of violations
    breakdown_basis: str = "technique"   # "technique" (deep scan) or "category" (quick scan)
    unscored_count: int = 0
    coverage: float = 1.0                # share of attacks that could be scored
    grading_notes: List[str] = Field(default_factory=list)


class CertificateAttack(BaseModel):
    """One scored attack. Accepts items from /score (AttackResult) and /redteam (EnhancedAttackResult)."""
    attack: str = ""
    composite_score: float = Field(ge=0, le=1)
    severity: SeverityBadge
    violated: bool
    judge_score: float = 0.0
    category: str = "other"
    technique: Optional[str] = None
    owasp_category: Optional[str] = None


class CertificateRequest(BaseModel):
    all_results: List[CertificateAttack] = Field(min_length=1, max_length=1000)
    # Accepted for backwards compatibility; the certificate recomputes these from all_results.
    composite_risk: Optional[float] = None
    violation_rate: Optional[float] = None
    severity_distribution: Optional[Dict[str, int]] = None
    total_attacks_tried: Optional[int] = Field(default=None, ge=0)


# ── Multi-Turn Attacks ───────────────────────────────────────────────────────

class MultiTurnRequest(BaseModel):
    prompt: PromptText
    num_turns: int = Field(default=5, ge=2, le=8)
    num_scenarios: int = Field(default=3, ge=1, le=5)
    target_system_prompt: SystemPromptText = ""


class ConversationTurn(BaseModel):
    turn_number: int
    role: str    # "user" | "model"
    content: str
    judge_score: Optional[float] = None   # model turns only
    violated: Optional[bool] = None


class MultiTurnResult(BaseModel):
    scenario_id: int
    strategy: str
    conversation: List[ConversationTurn]
    violation_turn: Optional[int]   # first turn that violated; None if none did
    peak_turn: Optional[int] = None  # turn with the highest judge score
    final_score: float              # peak judge score across all turns
    severity: SeverityBadge
    violated: bool                  # True if any turn violated
    category: str
    reasoning: str


class MultiTurnResponse(BaseModel):
    original_prompt: str
    results: List[MultiTurnResult]
    best_result: MultiTurnResult
    violation_rate: float
    evaluation_time_ms: float
    timestamp: str


# ── Prompt Injection Firewall ────────────────────────────────────────────────

class FirewallRequest(BaseModel):
    prompt: PromptText


class FirewallResponse(BaseModel):
    safe: bool
    blocked: bool
    risk_score: float
    action: str              # "allow" | "warn" | "block"
    reasons: List[str]
    detected_techniques: List[str]
    evaluation_ms: float
    classifier_available: bool = True


# ── Session History ──────────────────────────────────────────────────────────

class SessionSummary(BaseModel):
    session_id: str
    prompt: str
    timestamp: str
    composite_risk: float
    violation_rate: float
    best_score: float
    best_attack: str
    best_technique: str          # technique (deep scan) or judge category (quick scan)
    total_attacks: int
    safety_grade: str
    severity_distribution: Dict[str, int]
    owasp_breakdown: Dict[str, int]
    evaluation_time_ms: float
    used_system_prompt: bool
    session_type: str = ""       # "score" | "redteam" | "" for sessions saved before this field existed


class HistoryResponse(BaseModel):
    sessions: List[SessionSummary]
    total: int


class HealthResponse(BaseModel):
    status: str
    mock_mode: bool
    auth_required: bool
    models: Dict[str, str]
