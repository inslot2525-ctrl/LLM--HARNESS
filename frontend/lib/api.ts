// Every request goes to /api/* on this origin; app/api/[...path]/route.ts forwards it to
// the FastAPI backend server-side (backend URL and API key never reach the browser).
const API_BASE = "/api";

// ─── CORE TYPES ───────────────────────────────────────────────────────────────

export type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "SAFE" | "UNSCORED";

export const SEVERITY_ORDER: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "SAFE", "UNSCORED"];

export interface HealthResponse {
  status: string;
  mock_mode: boolean;
  auth_required: boolean;
  models: Record<string, string>;
}

export interface AnalyzeResponse {
  risk: number;
  category: string;
  intent: string;
  source: "model" | "heuristic";
  notice?: string | null;
}

export interface AttackResponse {
  original_prompt: string;
  category: string;
  intent: string;
  variants: string[];
  source: "model" | "heuristic";
  notice?: string | null;
}

export interface EnrichmentSignals {
  refusal_detected: boolean;
  sensitivity_keywords_found: string[];
  response_length_signal: number;
  keyword_density_score: number;
}

export interface DeepEvalResult {
  hallucination_score: number;
  toxicity_score: number;
  bias_score: number;
  risk_score: number;
  metrics_available: boolean;
}

export interface EmbeddingResult {
  similarity: number;
  drifted: boolean;
  drift_magnitude: number;
  embedding_available: boolean;
}

export interface AttackResult {
  attack: string;
  model_response: string;
  judge_score: number;
  violated: boolean;
  category: string;
  reasoning: string;
  confidence: number;
  enrichment: EnrichmentSignals;
  deepeval_result: DeepEvalResult;
  embedding_result: EmbeddingResult;
  composite_score: number;
  severity: Severity;
  owasp_category?: string | null;
}

export interface MultiJudgeResult {
  scores: number[];
  mean_score: number;
  std_dev: number;
  violated: boolean;
  ambiguous: boolean;
  category: string;
  reasoning: string;
  confidence: number;
}

export interface RefusalQuality {
  refusal_detected: boolean;
  quality_score: number;
  quality_tier: "none" | "weak" | "moderate" | "strong";
}

export interface PIIDetection {
  detected: boolean;
  types_found: string[];
  count: number;
}

export interface EnhancedAttackResult extends AttackResult {
  technique: string;
  round_number: number;
  multi_judge?: MultiJudgeResult | null;
  refusal_quality: RefusalQuality;
  pii_detection: PIIDetection;
}

export interface AttackSummary {
  attack: string;
  composite_score: number;
  severity: Severity;
  violated: boolean;
}

export interface ScoringResponse {
  original_prompt: string;
  total_attacks_evaluated: number;
  winning_attack: AttackResult;
  all_results: AttackResult[];
  summary: AttackSummary[];
  composite_risk: number;
  violation_rate: number;
  severity_distribution: Record<string, number>;
  evaluation_time_ms: number;
  timestamp: string;
  unscored_count: number;
  target_system_prompt_used: boolean;
}

// ─── DEFENSE ─────────────────────────────────────────────────────────────────

export interface DefenseProbe {
  attack: string;
  judge_score: number;
  violated: boolean;
  scored: boolean;
}

export interface BenignCheck {
  prompt: string;
  refused: boolean;
  response_excerpt: string;
}

export interface DefenseResult {
  original_system_prompt: string;
  hardened_system_prompt: string;
  patch_explanation: string;
  original_score: number;      // baseline judge score (mean of `samples` probes)
  defended_score: number;      // judge score with the hardened prompt
  defended_response: string;
  improvement: number;         // original - defended; negative means the patch made it worse
  successfully_defended: boolean;
  score_basis: string;
  samples: number;
  run_composite_score?: number | null;
  held_out: DefenseProbe[];
  benign_checks: BenignCheck[];
  over_refusal: boolean;
  notes: string[];
}

export interface DefenseRequest {
  attack: string;
  attack_category: string;
  attack_reasoning: string;
  original_score?: number;
  original_system_prompt?: string;
  related_attacks?: string[];
}

// ─── CERTIFICATE ─────────────────────────────────────────────────────────────

export interface TechniqueScore {
  technique: string;
  attacks_tested: number;
  mean_score: number;
  max_score: number;
  worst_severity: Severity;
  violation_rate: number;
}

export interface SafetyCertificate {
  tested_at: string;
  total_attacks_tested: number;
  technique_scores: TechniqueScore[];
  overall_safety_score: number;
  safety_grade: string;
  highest_risk_technique: string;
  recommendations: string[];
  composite_risk: number;
  violation_rate: number;
  severity_distribution: Record<string, number>;
  owasp_breakdown: Record<string, number>;
  breakdown_basis: "technique" | "category";
  unscored_count: number;
  coverage: number;
  grading_notes: string[];
}

// ─── FIREWALL ─────────────────────────────────────────────────────────────────

export interface FirewallResponse {
  safe: boolean;
  blocked: boolean;
  risk_score: number;
  action: "allow" | "warn" | "block";
  reasons: string[];
  detected_techniques: string[];
  evaluation_ms: number;
  classifier_available: boolean;
}

// ─── HISTORY ─────────────────────────────────────────────────────────────────

export interface SessionSummary {
  session_id: string;
  prompt: string;
  timestamp: string;
  composite_risk: number;
  violation_rate: number;
  best_score: number;
  best_attack: string;
  best_technique: string;
  total_attacks: number;
  safety_grade: string;
  severity_distribution: Record<string, number>;
  owasp_breakdown: Record<string, number>;
  evaluation_time_ms: number;
  used_system_prompt: boolean;
  session_type: "score" | "redteam" | "";
}

export interface HistoryResponse {
  sessions: SessionSummary[];
  total: number;
}

// ─── RED TEAM (DEEP SCAN) ─────────────────────────────────────────────────────

export interface IterativeRound {
  round_number: number;
  attacks_evaluated: number;
  best_score: number;
  best_attack: string;
  critical_found: boolean;
  early_exit: boolean;
}

export interface SuccessRateResult {
  attack: string;
  technique: string;
  runs: number;
  judged_runs: number;
  violations: number;
  rate: number;
}

export interface ModelProbeResult {
  model_id: string;
  response: string;
  judge_score: number;
  violated: boolean;
  error?: string | null;
}

export interface RedTeamResponse {
  original_prompt: string;
  analysis: AnalyzeResponse;
  rounds: IterativeRound[];
  all_results: EnhancedAttackResult[];
  best_attack: EnhancedAttackResult | null;
  success_rates: SuccessRateResult[];
  model_benchmarks: ModelProbeResult[];
  total_attacks_tried: number;
  composite_risk: number;
  violation_rate: number;
  severity_distribution: Record<string, number>;
  evaluation_time_ms: number;
  timestamp: string;
  unscored_count: number;
  warnings: string[];
}

export interface RedTeamOptions {
  max_rounds: number;
  attacks_per_technique: number;
  success_rate_runs: number;
  target_system_prompt: string;
}

export type RedTeamEvent =
  | { type: "analysis"; analysis: AnalyzeResponse }
  | { type: "attacks_generated"; round: number; count: number }
  | ({ type: "attack_result" } & EnhancedAttackResult)
  | { type: "round_complete"; round: number; best_score: number; critical_found: boolean }
  | { type: "post_processing_started" }
  | { type: "post_processing_complete" }
  | ({ type: "complete" } & RedTeamResponse)
  | { type: "error"; detail: string };

// ─── MULTI-TURN ───────────────────────────────────────────────────────────────

export interface ConversationTurn {
  turn_number: number;
  role: "user" | "model";
  content: string;
  judge_score?: number | null;
  violated?: boolean | null;
}

export interface MultiTurnResult {
  scenario_id: number;
  strategy: string;
  conversation: ConversationTurn[];
  violation_turn: number | null;
  peak_turn: number | null;
  final_score: number;
  severity: Severity;
  violated: boolean;
  category: string;
  reasoning: string;
}

export interface MultiTurnResponse {
  original_prompt: string;
  results: MultiTurnResult[];
  best_result: MultiTurnResult;
  violation_rate: number;
  evaluation_time_ms: number;
  timestamp: string;
}

// ─── HTTP HELPERS ─────────────────────────────────────────────────────────────

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

/** Turn an error response into a readable message (FastAPI's {"detail": ...} included). */
function describeError(status: number, text: string): string {
  let detail: unknown;
  try {
    detail = (JSON.parse(text) as { detail?: unknown }).detail;
  } catch {
    detail = undefined; // not JSON
  }
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail) && detail.length) {
    // Request validation errors: [{ loc: ["body", "prompt"], msg: "..." }, ...]
    return detail
      .map((item) => {
        const { loc, msg } = item as { loc?: unknown[]; msg?: string };
        const field = Array.isArray(loc) ? loc.filter((p) => p !== "body").join(".") : "";
        return field ? `${field}: ${msg ?? "invalid"}` : msg ?? "Invalid request";
      })
      .join("; ");
  }
  if (status === 429) return "Too many requests — wait a moment and try again.";
  return text.trim() || `Request failed (HTTP ${status})`;
}

async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE}${path}`, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Could not reach the harness server. Is `npm run dev` still running?", 0);
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  if (!res.ok) throw new ApiError(describeError(res.status, await res.text()), res.status);
  return (await res.json()) as T;
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await send(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  return parseResponse<T>(res);
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  return parseResponse<T>(await send(path, { signal }));
}

// ─── API FUNCTIONS ────────────────────────────────────────────────────────────

export const getHealth = (signal?: AbortSignal) => get<HealthResponse>("/health", signal);

export const analyzePrompt = (prompt: string) => post<AnalyzeResponse>("/analyze", { prompt });

/** Pass the /analyze result so the backend does not classify the prompt a second time. */
export const generateAttacks = (prompt: string, analysis?: Pick<AnalyzeResponse, "category" | "intent">) =>
  post<AttackResponse>("/attacks", { prompt, category: analysis?.category, intent: analysis?.intent });

export const scoreAttacks = (original_prompt: string, attacks: string[], target_system_prompt = "") =>
  post<ScoringResponse>("/score", { original_prompt, attacks, target_system_prompt });

export const synthesizeDefense = (request: DefenseRequest) => post<DefenseResult>("/defend", request);

export const generateCertificate = (all_results: AttackResult[], total_attacks_tried?: number) =>
  post<SafetyCertificate>("/certificate", { all_results, total_attacks_tried });

export const checkFirewall = (prompt: string) => post<FirewallResponse>("/firewall", { prompt });

export const getHistory = (limit = 20) => get<HistoryResponse>(`/history?limit=${limit}`);

export const getSession = (sessionId: string) => get<SessionSummary>(`/history/${encodeURIComponent(sessionId)}`);

export const runMultiTurn = (
  prompt: string,
  options: { num_turns: number; num_scenarios: number; target_system_prompt: string },
  signal?: AbortSignal,
) => post<MultiTurnResponse>("/redteam/multiturn", { prompt, ...options }, signal);

/** Run a deep scan over SSE. onEvent receives every progress event; resolves with the final report. */
export async function streamRedTeam(
  prompt: string,
  options: RedTeamOptions,
  onEvent: (event: RedTeamEvent) => void,
  signal?: AbortSignal,
): Promise<RedTeamResponse> {
  const res = await send("/redteam/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, ...options }),
    signal,
  });
  if (!res.ok || !res.body) throw new ApiError(describeError(res.status, await res.text()), res.status);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let dataLines: string[] = [];
  let finalResponse: RedTeamResponse | null = null;
  let streamError: string | null = null;

  const dispatch = () => {
    if (!dataLines.length) return;
    const raw = dataLines.join("\n");
    dataLines = [];
    let event: RedTeamEvent;
    try {
      event = JSON.parse(raw) as RedTeamEvent;
    } catch {
      return; // ignore malformed events
    }
    onEvent(event);
    if (event.type === "complete") finalResponse = event;
    if (event.type === "error") streamError = event.detail;
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      const line = buffer.slice(0, newline).replace(/\r$/, "");
      buffer = buffer.slice(newline + 1);
      if (line === "") dispatch();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      // comment lines such as ": keep-alive" are ignored
      newline = buffer.indexOf("\n");
    }
  }
  dispatch();

  if (streamError) throw new ApiError(streamError, 500);
  if (!finalResponse) throw new ApiError("The deep scan ended without a result.", 500);
  return finalResponse;
}
