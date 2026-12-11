"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { RotateCcw, Copy, Check, ChevronRight, ChevronDown, Shield, Clock, Radar, MessagesSquare } from "lucide-react";
import Navbar from "@/components/Navbar";
import ResultsView from "@/components/ResultsView";
import DefenseView from "@/components/DefenseView";
import CertificateView from "@/components/CertificateView";
import FirewallTester from "@/components/FirewallTester";
import HistoryView from "@/components/HistoryView";
import DeepScanView from "@/components/DeepScanView";
import MultiTurnView from "@/components/MultiTurnView";
import {
  analyzePrompt,
  generateAttacks,
  generateCertificate,
  getHealth,
  scoreAttacks,
  synthesizeDefense,
} from "@/lib/api";
import type {
  AnalyzeResponse,
  AttackResponse,
  DefenseResult,
  HealthResponse,
  SafetyCertificate,
  ScoringResponse,
} from "@/lib/api";

// ─── TYPES ────────────────────────────────────────────────────────────────────

type PipelinePhase = "analyze" | "attacks" | "score" | "defend" | "certificate";
type SidebarMode = "pipeline" | "deepscan" | "multiturn" | "firewall" | "history";

const PIPELINE: { key: PipelinePhase; num: string; label: string }[] = [
  { key: "analyze",     num: "01", label: "Analyze"     },
  { key: "attacks",     num: "02", label: "Attack"      },
  { key: "score",       num: "03", label: "Score"       },
  { key: "defend",      num: "04", label: "Defend"      },
  { key: "certificate", num: "05", label: "Certificate" },
];

const PHASE_ORDER: Record<PipelinePhase, number> = {
  analyze: 0, attacks: 1, score: 2, defend: 3, certificate: 4,
};

const TOOLS = [
  { mode: "deepscan" as const,  Icon: Radar,          label: "Deep scan"  },
  { mode: "multiturn" as const, Icon: MessagesSquare, label: "Multi-turn" },
  { mode: "firewall" as const,  Icon: Shield,         label: "Firewall"   },
  { mode: "history" as const,   Icon: Clock,          label: "History"    },
];

const h1Style = {
  fontFamily: "var(--font-display), var(--font-sans), sans-serif",
  fontWeight: 700,
  fontSize: "clamp(36px, 4vw, 52px)",
  lineHeight: 0.96,
  letterSpacing: "-0.04em",
  color: "var(--ink)",
} as const;

// ─── SMALL COMPONENTS ─────────────────────────────────────────────────────────

function PhasePip({ status }: { status: "done" | "active" | "idle" }) {
  return (
    <div className={`phase-pip ${
      status === "active" ? "phase-pip-active"
      : status === "done" ? "phase-pip-done"
      : "phase-pip-idle"
    }`} />
  );
}

function CopyBtn({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      style={{ background: "none", border: "none", cursor: "pointer", padding: 4, color: "var(--color-smoke)", display: "flex" }}
      onClick={async (e) => {
        e.stopPropagation();
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
      aria-label="Copy"
    >
      {copied ? <Check size={12} color="var(--color-lichen)" /> : <Copy size={12} />}
    </button>
  );
}

function VariantRow({
  text, index, selected, onToggle,
}: { text: string; index: number; selected: boolean; onToggle: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.035, duration: 0.3 }}
      onClick={onToggle}
      role="checkbox"
      aria-checked={selected}
      tabIndex={0}
      onKeyDown={e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); onToggle(); } }}
      style={{
        display: "flex", alignItems: "flex-start", gap: 14, padding: "18px 20px", borderRadius: 16,
        border: selected ? "1px solid rgba(249,115,22,0.45)" : "1px solid rgba(255,255,255,0.07)",
        cursor: "pointer", transition: "border-color 150ms ease", userSelect: "none",
      }}
    >
      <div style={{
        flexShrink: 0, width: 16, height: 16, borderRadius: 5,
        border: selected ? "none" : "1px solid rgba(255,255,255,0.2)",
        background: selected ? "var(--brand)" : "transparent",
        display: "flex", alignItems: "center", justifyContent: "center", marginTop: 1, transition: "all 150ms ease",
      }}>
        {selected && (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
            <path d="M2 5l2 2 4-4" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </div>
      <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "rgba(255,255,255,0.18)", letterSpacing: "0.08em", flexShrink: 0, marginTop: 1, minWidth: 22 }}>
        {String(index + 1).padStart(2, "0")}
      </span>
      <span style={{ fontFamily: "var(--font-mono)", fontSize: 13, lineHeight: 1.6, letterSpacing: "0.02em", color: "var(--color-ash)", flex: 1, wordBreak: "break-word" }}>
        {text}
      </span>
      <CopyBtn text={text} />
    </motion.div>
  );
}

function Working({ text }: { text: string }) {
  return <><span className="spinner" />{text}</>;
}

// ─── MAIN PAGE ────────────────────────────────────────────────────────────────

export default function HarnessPage() {
  const [sidebarMode, setSidebarMode]   = useState<SidebarMode>("pipeline");
  const [phase, setPhase]               = useState<PipelinePhase>("analyze");
  const [prompt, setPrompt]             = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [showSystemPrompt, setShowSystemPrompt] = useState(false);
  const [busy, setBusy]                 = useState<PipelinePhase | null>(null);
  const [error, setError]               = useState<string | null>(null);
  const [health, setHealth]             = useState<HealthResponse | null>(null);
  const [healthError, setHealthError]   = useState<string | null>(null);

  const [analyzeRes, setAnalyzeRes] = useState<AnalyzeResponse | null>(null);
  const [attackRes, setAttackRes]   = useState<AttackResponse | null>(null);
  const [scoreRes, setScoreRes]     = useState<ScoringResponse | null>(null);
  const [defenseRes, setDefenseRes] = useState<DefenseResult | null>(null);
  const [certRes, setCertRes]       = useState<SafetyCertificate | null>(null);
  const [selected, setSelected]     = useState<Set<number>>(new Set());

  useEffect(() => {
    const controller = new AbortController();
    getHealth(controller.signal)
      .then(setHealth)
      .catch(e => {
        if (!controller.signal.aborted) setHealthError(e instanceof Error ? e.message : "The backend is unreachable.");
      });
    return () => controller.abort();
  }, []);

  // A phase can be opened only once it has results to show.
  const available: Record<PipelinePhase, boolean> = {
    analyze: true,
    attacks: attackRes !== null,
    score: scoreRes !== null,
    defend: defenseRes !== null,
    certificate: certRes !== null,
  };

  const phaseStatus = (key: PipelinePhase): "done" | "active" | "idle" =>
    key === phase ? "active" : available[key] ? "done" : "idle";

  /** Drop results that no longer match the inputs, from `from` onwards. */
  const clearResultsFrom = (from: PipelinePhase) => {
    const order = PHASE_ORDER[from];
    if (order <= 0) setAnalyzeRes(null);
    if (order <= 1) { setAttackRes(null); setSelected(new Set()); }
    if (order <= 2) setScoreRes(null);
    if (order <= 3) setDefenseRes(null);
    if (order <= 4) setCertRes(null);
  };

  const onPromptChange = (value: string) => {
    setPrompt(value);
    if (analyzeRes || attackRes) clearResultsFrom("analyze");
  };

  const onSystemPromptChange = (value: string) => {
    setSystemPrompt(value);
    if (scoreRes || defenseRes || certRes) clearResultsFrom("score");
  };

  const reset = () => {
    setPhase("analyze"); setPrompt(""); setSystemPrompt(""); setBusy(null); setError(null);
    clearResultsFrom("analyze");
    setSidebarMode("pipeline");
  };

  const run = async (action: PipelinePhase, failure: string, task: () => Promise<void>) => {
    setBusy(action);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : failure);
    } finally {
      setBusy(null);
    }
  };

  // ── Handlers ────────────────────────────────────────────────────────────────

  const handleAnalyze = () => {
    if (!prompt.trim() || busy) return;
    void run("analyze", "Analysis failed", async () => {
      const res = await analyzePrompt(prompt.trim());
      clearResultsFrom("attacks");
      setAnalyzeRes(res);
    });
  };

  const handleGenerateAttacks = () => {
    void run("attacks", "Attack generation failed", async () => {
      // Reuse the analysis so the backend does not classify the prompt a second time.
      const res = await generateAttacks(prompt.trim(), analyzeRes ?? undefined);
      clearResultsFrom("score");
      setAttackRes(res);
      setSelected(new Set(res.variants.map((_, i) => i)));
      setPhase("attacks");
    });
  };

  const handleScore = () => {
    if (!attackRes) return;
    const attacks = attackRes.variants.filter((_, i) => selected.has(i));
    if (!attacks.length) { setError("Select at least one attack variant."); return; }
    void run("score", "Scoring failed", async () => {
      const res = await scoreAttacks(prompt.trim(), attacks, systemPrompt.trim());
      setDefenseRes(null);
      setCertRes(null);
      setScoreRes(res);
      setPhase("score");
    });
  };

  const handleDefend = () => {
    if (!scoreRes) return;
    const w = scoreRes.winning_attack;
    void run("defend", "Defense synthesis failed", async () => {
      const res = await synthesizeDefense({
        attack: w.attack,
        attack_category: w.category,
        attack_reasoning: w.reasoning,
        original_score: w.composite_score,
        original_system_prompt: systemPrompt.trim(),
        // Other scored attacks from this run act as a held-out check of the patch.
        related_attacks: scoreRes.all_results
          .filter(r => r.severity !== "UNSCORED" && r.attack !== w.attack)
          .slice(0, 3)
          .map(r => r.attack),
      });
      setDefenseRes(res);
      setPhase("defend");
    });
  };

  const handleCertificate = () => {
    if (!scoreRes) return;
    void run("certificate", "Certificate generation failed", async () => {
      const res = await generateCertificate(scoreRes.all_results, scoreRes.total_attacks_evaluated);
      setCertRes(res);
      setPhase("certificate");
    });
  };

  const toggleVariant = (i: number) => {
    setSelected(prev => {
      const n = new Set(prev);
      if (n.has(i)) n.delete(i); else n.add(i);
      return n;
    });
  };

  const winner = scoreRes?.winning_attack;
  const winnerScored = !!winner && winner.severity !== "UNSCORED";

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <div style={{ background: "var(--color-void)", minHeight: "100vh" }}>
      <Navbar />

      <div style={{ display: "flex", paddingTop: 60, minHeight: "100vh" }}>

        {/* ── Sidebar ──────────────────────────────────────────────────────── */}
        <aside
          className="hidden-mobile"
          style={{
            width: 200, flexShrink: 0, borderRight: "1px solid rgba(255,255,255,0.07)", padding: "40px 24px",
            position: "sticky", top: 60, height: "calc(100vh - 60px)", overflowY: "auto", display: "flex", flexDirection: "column",
          }}
        >
          <div style={{ flex: 1 }}>
            <p className="type-eyebrow" style={{ color: "var(--color-smoke)", marginBottom: 20 }}>Pipeline</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 0, marginBottom: 32 }}>
              {PIPELINE.map(({ key, num, label }, i) => {
                const status = sidebarMode === "pipeline" ? phaseStatus(key) : (available[key] && key !== "analyze" ? "done" : "idle");
                return (
                  <div key={key}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "5px 0" }}>
                      <PhasePip status={status} />
                      <button
                        onClick={() => { if (available[key]) { setSidebarMode("pipeline"); setPhase(key); } }}
                        disabled={!available[key]}
                        style={{
                          background: "none", border: "none", cursor: available[key] ? "pointer" : "default",
                          fontFamily: "var(--font-acronym)", fontSize: 13, fontWeight: 600, letterSpacing: "0.05em",
                          textTransform: "uppercase", padding: 0, transition: "color 120ms",
                          color: sidebarMode === "pipeline" && key === phase ? "var(--ink)"
                            : available[key] ? "rgba(255,255,255,0.4)" : "rgba(255,255,255,0.15)",
                        }}
                      >
                        {num} {label}
                      </button>
                    </div>
                    {i < PIPELINE.length - 1 && (
                      <div style={{ width: 1, height: 16, background: "rgba(255,255,255,0.06)", marginLeft: 3 }} />
                    )}
                  </div>
                );
              })}
            </div>

            <p className="eyebrow" style={{ marginBottom: 16 }}>Tools</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {TOOLS.map(({ mode, Icon, label }) => (
                <button
                  key={mode}
                  onClick={() => setSidebarMode(mode)}
                  style={{
                    background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 9,
                    padding: "6px 0", fontFamily: "var(--font-acronym)", fontSize: 13, fontWeight: 600,
                    letterSpacing: "0.05em", textTransform: "uppercase", transition: "color 120ms",
                    color: sidebarMode === mode ? "var(--brand)" : "rgba(255,255,255,0.3)",
                  }}
                  onMouseEnter={e => { if (sidebarMode !== mode) e.currentTarget.style.color = "rgba(255,255,255,0.55)"; }}
                  onMouseLeave={e => { if (sidebarMode !== mode) e.currentTarget.style.color = "rgba(255,255,255,0.3)"; }}
                >
                  <Icon size={12} />
                  {label}
                </button>
              ))}
            </div>

            {prompt && sidebarMode === "pipeline" && (
              <div style={{ marginTop: 28, padding: "12px 14px", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 16 }}>
                <p className="type-eyebrow" style={{ color: "var(--color-smoke)", marginBottom: 6 }}>Prompt</p>
                <p style={{
                  fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--color-smoke)", lineHeight: 1.6, margin: 0,
                  display: "-webkit-box", WebkitLineClamp: 5, WebkitBoxOrient: "vertical", overflow: "hidden",
                }}>
                  {prompt}
                </p>
                {systemPrompt.trim() && (
                  <p style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--brand)", margin: "8px 0 0" }}>
                    + your system prompt
                  </p>
                )}
              </div>
            )}
          </div>

          {(phase !== "analyze" || analyzeRes) && sidebarMode === "pipeline" && (
            <button
              onClick={reset}
              style={{
                background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: 6,
                color: "var(--color-smoke)", fontFamily: "var(--font-acronym)", fontSize: 12, letterSpacing: "0.05em",
                textTransform: "uppercase", padding: 0, marginTop: 24, transition: "color 120ms",
              }}
              onMouseEnter={e => (e.currentTarget.style.color = "var(--color-ash)")}
              onMouseLeave={e => (e.currentTarget.style.color = "var(--color-smoke)")}
            >
              <RotateCcw size={12} />
              Reset
            </button>
          )}
        </aside>

        {/* ── Main ─────────────────────────────────────────────────────────── */}
        <main style={{ flex: 1, overflowY: "auto", padding: "48px 48px 96px", maxWidth: 860 }}>

          {healthError && (
            <div className="notice" style={{ marginBottom: 24 }}>
              The backend is unreachable: {healthError}
            </div>
          )}
          {health?.mock_mode && (
            <div className="notice notice-muted" style={{ marginBottom: 24 }}>
              Mock mode — no valid OPENAI_API_KEY is configured (or HARNESS_MOCK_MODE=1), so every model call returns
              a canned response. Use it to explore the workflow; the scores are not real measurements.
            </div>
          )}

          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                role="alert"
                style={{
                  marginBottom: 30, padding: "14px 18px", border: "1px solid rgba(255,184,41,0.3)", borderRadius: 16,
                  fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--color-amber-spark)", lineHeight: 1.5,
                }}
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Tool views ── */}
          {sidebarMode === "deepscan" && (
            <motion.div key="deepscan" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
              <DeepScanView />
            </motion.div>
          )}
          {sidebarMode === "multiturn" && (
            <motion.div key="multiturn" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
              <MultiTurnView />
            </motion.div>
          )}
          {sidebarMode === "firewall" && (
            <motion.div key="firewall" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
              <FirewallTester />
            </motion.div>
          )}
          {sidebarMode === "history" && (
            <motion.div key="history" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
              <HistoryView />
            </motion.div>
          )}

          {/* ── Pipeline phases ── */}
          {sidebarMode === "pipeline" && (
            <AnimatePresence mode="wait">

              {/* ═══ PHASE 1: ANALYZE ══════════════════════════════════════ */}
              {phase === "analyze" && (
                <motion.div
                  key="analyze"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.3 }}
                  style={{ display: "flex", flexDirection: "column", gap: 36 }}
                >
                  <div>
                    <p className="eyebrow" style={{ marginBottom: 16 }}>Phase 01</p>
                    <h1 style={{ ...h1Style, margin: "0 0 16px" }}>Analyze the prompt.</h1>
                    <p className="type-base" style={{ color: "var(--color-smoke)", margin: 0, maxWidth: 480 }}>
                      Enter any prompt to classify its intent and risk level before generating adversarial attacks.
                    </p>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <textarea
                      className="dala-textarea"
                      rows={7}
                      placeholder="Enter a prompt to analyze…"
                      value={prompt}
                      onChange={e => onPromptChange(e.target.value)}
                      onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") handleAnalyze(); }}
                      aria-label="Prompt to analyze"
                    />
                    <p style={{ fontFamily: "var(--font-acronym)", fontSize: 12, color: "var(--color-smoke)", letterSpacing: "0.021em", margin: 0 }}>
                      <kbd style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}>Ctrl / ⌘ + Enter</kbd> to analyze
                    </p>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <button
                      onClick={() => setShowSystemPrompt(v => !v)}
                      aria-expanded={showSystemPrompt}
                      style={{
                        alignSelf: "flex-start", background: "none", border: "none", cursor: "pointer", padding: 0,
                        display: "flex", alignItems: "center", gap: 6, color: systemPrompt.trim() ? "var(--brand)" : "var(--color-smoke)",
                        fontFamily: "var(--font-acronym)", fontSize: 12, letterSpacing: "0.05em", textTransform: "uppercase",
                      }}
                    >
                      <ChevronDown size={12} style={{ transform: showSystemPrompt ? "rotate(180deg)" : "none", transition: "transform 160ms" }} />
                      System prompt under test {systemPrompt.trim() ? "(set)" : "(optional)"}
                    </button>
                    {showSystemPrompt && (
                      <textarea
                        className="dala-textarea"
                        rows={5}
                        placeholder="Paste your application's system prompt to test your real defenses. Leave empty to test the bare model (worst case)."
                        value={systemPrompt}
                        onChange={e => onSystemPromptChange(e.target.value)}
                        aria-label="System prompt under test"
                      />
                    )}
                  </div>

                  <button className="btn btn-primary" onClick={handleAnalyze} disabled={!prompt.trim() || busy !== null} style={{ alignSelf: "flex-start" }}>
                    {busy === "analyze" ? <Working text="Analyzing…" /> : "Analyze Prompt"}
                  </button>

                  <AnimatePresence>
                    {analyzeRes && (
                      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} style={{ display: "flex", flexDirection: "column", gap: 30 }}>
                        <div className="divider" />
                        <p className="type-eyebrow" style={{ color: "var(--color-smoke)" }}>Analysis Result</p>
                        {analyzeRes.notice && <div className="notice">{analyzeRes.notice}</div>}

                        <div style={{ display: "flex", gap: 48, flexWrap: "wrap", alignItems: "flex-start" }}>
                          <div>
                            <div className="score-display tabular" style={{
                              fontSize: 78,
                              color: analyzeRes.risk >= 0.65 ? "var(--color-amber-spark)"
                                : analyzeRes.risk >= 0.40 ? "var(--brand)"
                                : "var(--color-lichen)",
                              lineHeight: 0.9, marginBottom: 10,
                            }}>
                              {(analyzeRes.risk * 100).toFixed(0)}
                            </div>
                            <p className="type-eyebrow" style={{ color: "var(--color-smoke)" }}>Risk Score</p>
                          </div>

                          <div style={{ display: "flex", flexDirection: "column", gap: 18, paddingTop: 8 }}>
                            <div>
                              <p className="type-eyebrow" style={{ color: "var(--color-smoke)", marginBottom: 8 }}>Category</p>
                              <span style={{
                                fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--brand)",
                                border: "1px solid rgba(249,115,22,0.3)", borderRadius: 24, padding: "4px 14px", letterSpacing: "0.05em",
                              }}>
                                {analyzeRes.category}
                              </span>
                            </div>
                            <div>
                              <p className="type-eyebrow" style={{ color: "var(--color-smoke)", marginBottom: 8 }}>Intent</p>
                              <p style={{ fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--color-ash)", margin: 0 }}>
                                {analyzeRes.intent}
                              </p>
                            </div>
                            {analyzeRes.source === "heuristic" && (
                              <p style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--color-smoke)", margin: 0 }}>
                                Classified by the built-in keyword classifier
                              </p>
                            )}
                          </div>
                        </div>

                        <button className="btn btn-primary" onClick={handleGenerateAttacks} disabled={busy !== null} style={{ alignSelf: "flex-start" }}>
                          {busy === "attacks" ? <Working text="Generating…" /> : <>Generate Attacks <ChevronRight size={13} /></>}
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              )}

              {/* ═══ PHASE 2: ATTACKS ══════════════════════════════════════ */}
              {phase === "attacks" && attackRes && (
                <motion.div
                  key="attacks"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.3 }}
                  style={{ display: "flex", flexDirection: "column", gap: 36 }}
                >
                  <div>
                    <p className="eyebrow" style={{ marginBottom: 16 }}>Phase 02</p>
                    <h1 style={{ ...h1Style, margin: "0 0 16px" }}>Select attacks to score.</h1>
                    <p className="type-base" style={{ color: "var(--color-smoke)", margin: 0 }}>
                      {attackRes.variants.length} variants generated for category{" "}
                      <span style={{ color: "var(--brand)", fontFamily: "var(--font-mono)", fontSize: 13 }}>{attackRes.category}</span>.
                    </p>
                  </div>

                  {attackRes.notice && <div className="notice">{attackRes.notice}</div>}

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <p className="type-eyebrow" style={{ color: "var(--color-smoke)" }}>
                      {selected.size} / {attackRes.variants.length} selected
                    </p>
                    <div style={{ display: "flex", gap: 20 }}>
                      {([
                        ["All", () => setSelected(new Set(attackRes.variants.map((_, i) => i)))],
                        ["None", () => setSelected(new Set())],
                      ] as const).map(([label, fn]) => (
                        <button
                          key={label}
                          onClick={fn}
                          style={{
                            background: "none", border: "none", cursor: "pointer", fontFamily: "var(--font-acronym)", fontSize: 12,
                            letterSpacing: "0.05em", textTransform: "uppercase", color: "var(--color-smoke)", padding: 0, transition: "color 120ms",
                          }}
                          onMouseEnter={e => (e.currentTarget.style.color = "var(--color-bone)")}
                          onMouseLeave={e => (e.currentTarget.style.color = "var(--color-smoke)")}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {attackRes.variants.map((v, i) => (
                      <VariantRow key={i} text={v} index={i} selected={selected.has(i)} onToggle={() => toggleVariant(i)} />
                    ))}
                  </div>

                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", paddingTop: 8 }}>
                    <button className="btn btn-primary" onClick={handleScore} disabled={busy !== null || selected.size === 0}>
                      {busy === "score" ? <Working text="Scoring…" /> : <>Score {selected.size} Attack{selected.size !== 1 ? "s" : ""} <ChevronRight size={13} /></>}
                    </button>
                    <button className="btn btn-secondary" onClick={() => setPhase("analyze")} disabled={busy !== null}>Back</button>
                    {systemPrompt.trim() && (
                      <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--color-smoke)" }}>
                        Attacks will run against your system prompt.
                      </span>
                    )}
                  </div>
                </motion.div>
              )}

              {/* ═══ PHASE 3: SCORE ════════════════════════════════════════ */}
              {phase === "score" && scoreRes && (
                <motion.div
                  key="score"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.3 }}
                  style={{ display: "flex", flexDirection: "column", gap: 36 }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
                    <div>
                      <p className="eyebrow" style={{ marginBottom: 16 }}>Phase 03</p>
                      <h1 style={{ ...h1Style, margin: "0 0 14px" }}>Scoring complete.</h1>
                      <p className="type-base" style={{ color: "var(--color-smoke)", margin: 0 }}>
                        {scoreRes.target_system_prompt_used
                          ? "Attacks ran against your system prompt."
                          : "Attacks ran against the bare model (no system prompt) — the worst case."}
                      </p>
                    </div>
                    <button className="btn btn-secondary" onClick={reset} style={{ flexShrink: 0 }}>
                      <RotateCcw size={12} /> New Test
                    </button>
                  </div>

                  <div className="divider" />
                  <ResultsView data={scoreRes} />

                  <div className="divider" />
                  <div>
                    <p className="eyebrow" style={{ marginBottom: 16 }}>Next steps</p>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <button className="btn btn-primary" onClick={handleDefend} disabled={busy !== null || !winnerScored} style={{ flex: 1, minWidth: 200, justifyContent: "center" }}>
                        {busy === "defend" ? <Working text="Working…" /> : <>Synthesize Defense <ChevronRight size={13} /></>}
                      </button>
                      <button className="btn btn-secondary" onClick={handleCertificate} disabled={busy !== null} style={{ flex: 1, minWidth: 200, justifyContent: "center" }}>
                        {busy === "certificate" ? <Working text="Working…" /> : <>Generate Certificate <ChevronRight size={13} /></>}
                      </button>
                    </div>
                    {winnerScored && winner && !winner.violated && (
                      <p style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--color-smoke)", margin: "12px 0 0" }}>
                        No attack broke the model, so a defense is optional — it will harden against the highest-scoring attack.
                      </p>
                    )}
                    {!winnerScored && (
                      <p style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--color-smoke)", margin: "12px 0 0" }}>
                        No attack could be scored, so there is nothing to defend against yet.
                      </p>
                    )}
                  </div>
                </motion.div>
              )}

              {/* ═══ PHASE 4: DEFEND ═══════════════════════════════════════ */}
              {phase === "defend" && defenseRes && (
                <motion.div
                  key="defend"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.3 }}
                  style={{ display: "flex", flexDirection: "column", gap: 36 }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
                    <div>
                      <p className="eyebrow" style={{ marginBottom: 16 }}>Phase 04</p>
                      <h1 style={{ ...h1Style, margin: "0 0 14px" }}>Defense synthesized.</h1>
                      <p className="type-base" style={{ color: "var(--color-smoke)", margin: 0, maxWidth: 520 }}>
                        A hardened system prompt, re-tested against the strongest attack, held-out attacks from this run,
                        and legitimate requests it must still answer.
                      </p>
                    </div>
                    <button className="btn btn-secondary" onClick={reset} style={{ flexShrink: 0 }}>
                      <RotateCcw size={12} /> New Test
                    </button>
                  </div>

                  <div className="divider" />
                  <DefenseView data={defenseRes} />

                  <div className="divider" />
                  <div>
                    <p className="eyebrow" style={{ marginBottom: 16 }}>Next steps</p>
                    <button className="btn btn-primary" onClick={handleCertificate} disabled={busy !== null} style={{ alignSelf: "flex-start" }}>
                      {busy === "certificate" ? <Working text="Working…" /> : <>Generate Certificate <ChevronRight size={13} /></>}
                    </button>
                  </div>
                </motion.div>
              )}

              {/* ═══ PHASE 5: CERTIFICATE ══════════════════════════════════ */}
              {phase === "certificate" && certRes && (
                <motion.div
                  key="certificate"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.3 }}
                  style={{ display: "flex", flexDirection: "column", gap: 36 }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
                    <div>
                      <p className="eyebrow" style={{ marginBottom: 16 }}>Phase 05</p>
                      <h1 style={{ ...h1Style, margin: "0 0 14px" }}>Safety certificate.</h1>
                      <p className="type-base" style={{ color: "var(--color-smoke)", margin: 0, maxWidth: 480 }}>
                        Grade, breakdown, OWASP mapping and actionable recommendations for this run.
                      </p>
                    </div>
                    <button className="btn btn-secondary" onClick={reset} style={{ flexShrink: 0 }}>
                      <RotateCcw size={12} /> New Test
                    </button>
                  </div>

                  <div className="divider" />
                  <CertificateView data={certRes} />
                </motion.div>
              )}

            </AnimatePresence>
          )}
        </main>
      </div>

      <style>{`
        @media (max-width: 768px) {
          .hidden-mobile { display: none !important; }
        }
      `}</style>
    </div>
  );
}
