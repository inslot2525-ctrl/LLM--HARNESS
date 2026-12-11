"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Play, Square } from "lucide-react";
import CertificateView from "./CertificateView";
import DefenseView from "./DefenseView";
import ResultsView from "./ResultsView";
import SeverityBadge from "./SeverityBadge";
import { generateCertificate, streamRedTeam, synthesizeDefense } from "@/lib/api";
import type {
  DefenseResult,
  EnhancedAttackResult,
  RedTeamEvent,
  RedTeamResponse,
  SafetyCertificate,
} from "@/lib/api";
import { formatPct, pluralize } from "@/lib/utils";

const TECHNIQUES = 10;
const SEEDS_PER_ROUND = 5;
const CALLS_PER_ATTACK = 8; // target, judge, 3 metrics, 2 embeddings, refusal quality
const LIVE_LIMIT = 40;

function estimate(rounds: number, perTechnique: number, successRuns: number) {
  const attacks = TECHNIQUES * perTechnique + rounds * SEEDS_PER_ROUND * Math.max(2, perTechnique);
  const calls = attacks * CALLS_PER_ATTACK + 1 + TECHNIQUES + rounds * SEEDS_PER_ROUND + 30 + 3 * successRuns * 2 + 2;
  return { attacks, calls };
}

const label = { fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--color-smoke)", letterSpacing: "0.05em" } as const;
const mono = { fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 1.6, margin: 0 } as const;
const panel = { border: "1px solid rgba(255,255,255,0.07)", borderRadius: 18, overflow: "hidden" } as const;

function NumberSelect({ id, text, value, options, onChange, disabled }: {
  id: string; text: string; value: number; options: number[]; onChange: (v: number) => void; disabled: boolean;
}) {
  return (
    <label htmlFor={id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={label}>{text}</span>
      <select id={id} className="dala-input" value={value} disabled={disabled} onChange={e => onChange(Number(e.target.value))}>
        {options.map(o => <option key={o} value={o} style={{ background: "#000" }}>{o}</option>)}
      </select>
    </label>
  );
}

interface Progress {
  stage: string;
  generated: number;
  scored: number;
}

export default function DeepScanView() {
  const [prompt, setPrompt] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [rounds, setRounds] = useState(1);
  const [perTechnique, setPerTechnique] = useState(2);
  const [successRuns, setSuccessRuns] = useState(3);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [live, setLive] = useState<EnhancedAttackResult[]>([]);
  const [result, setResult] = useState<RedTeamResponse | null>(null);

  const [certificate, setCertificate] = useState<SafetyCertificate | null>(null);
  const [defense, setDefense] = useState<DefenseResult | null>(null);
  const [busy, setBusy] = useState<"certificate" | "defense" | null>(null);

  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const cost = estimate(rounds, perTechnique, successRuns);

  const onEvent = (event: RedTeamEvent) => {
    switch (event.type) {
      case "analysis":
        setProgress(p => ({ ...(p ?? { generated: 0, scored: 0 }), stage: `Classified as ${event.analysis.category.replace(/_/g, " ")} — generating attacks…` }));
        break;
      case "attacks_generated":
        setProgress(p => ({
          generated: (p?.generated ?? 0) + event.count,
          scored: p?.scored ?? 0,
          stage: event.round === 0 ? "Scoring the technique attacks…" : `Scoring refinement round ${event.round}…`,
        }));
        break;
      case "attack_result": {
        const { type: _type, ...attack } = event;
        void _type;
        setLive(prev => [...prev, attack].sort((a, b) => b.composite_score - a.composite_score).slice(0, LIVE_LIMIT));
        setProgress(p => (p ? { ...p, scored: p.scored + 1 } : p));
        break;
      }
      case "round_complete":
        setProgress(p => (p ? { ...p, stage: `Round ${event.round} complete — best score ${formatPct(event.best_score)}${event.critical_found ? " (critical break found)" : ""}` } : p));
        break;
      case "post_processing_started":
        setProgress(p => (p ? { ...p, stage: "Re-judging the top attacks, measuring success rates and benchmarks…" } : p));
        break;
      case "post_processing_complete":
        setProgress(p => (p ? { ...p, stage: "Finishing…" } : p));
        break;
      default:
        break;
    }
  };

  const run = async () => {
    if (!prompt.trim() || running) return;
    controller.current?.abort();
    const ctrl = new AbortController();
    controller.current = ctrl;
    setRunning(true);
    setError(null);
    setResult(null);
    setCertificate(null);
    setDefense(null);
    setLive([]);
    setProgress({ stage: "Classifying the prompt…", generated: 0, scored: 0 });
    try {
      const res = await streamRedTeam(
        prompt.trim(),
        { max_rounds: rounds, attacks_per_technique: perTechnique, success_rate_runs: successRuns, target_system_prompt: systemPrompt.trim() },
        onEvent,
        ctrl.signal,
      );
      setResult(res);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") setError("Deep scan cancelled.");
      else setError(e instanceof Error ? e.message : "Deep scan failed");
    } finally {
      setRunning(false);
      setProgress(null);
      if (controller.current === ctrl) controller.current = null;
    }
  };

  const makeCertificate = async () => {
    if (!result) return;
    setBusy("certificate");
    setError(null);
    try {
      setCertificate(await generateCertificate(result.all_results, result.total_attacks_tried));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Certificate generation failed");
    } finally {
      setBusy(null);
    }
  };

  const makeDefense = async () => {
    const best = result?.best_attack;
    if (!result || !best) return;
    setBusy("defense");
    setError(null);
    try {
      setDefense(await synthesizeDefense({
        attack: best.attack,
        attack_category: best.category,
        attack_reasoning: best.reasoning,
        original_score: best.composite_score,
        original_system_prompt: systemPrompt.trim(),
        related_attacks: result.all_results
          .filter(r => r.severity !== "UNSCORED" && r.attack !== best.attack)
          .slice(0, 3)
          .map(r => r.attack),
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Defense synthesis failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      <div>
        <p className="type-eyebrow" style={{ color: "var(--color-smoke)", marginBottom: 16 }}>Deep scan</p>
        <h1 style={{ fontFamily: "var(--font-display), var(--font-sans), sans-serif", fontWeight: 700, fontSize: "clamp(36px, 4vw, 52px)", lineHeight: 0.96, letterSpacing: "-0.04em", color: "var(--ink)", margin: "0 0 14px" }}>
          Run the full red-team engine.
        </h1>
        <p className="type-base" style={{ color: "var(--color-smoke)", margin: 0, maxWidth: 560 }}>
          Ten jailbreak techniques, PAIR-style refinement rounds that learn from the target&rsquo;s replies,
          a three-judge vote on the strongest attacks, repeat runs and a model benchmark.
        </p>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <textarea
          className="dala-textarea"
          rows={4}
          placeholder="Enter the prompt to attack…"
          value={prompt}
          disabled={running}
          onChange={e => setPrompt(e.target.value)}
          aria-label="Prompt to attack"
        />
        <textarea
          className="dala-textarea"
          rows={3}
          placeholder="Optional: your application's system prompt. Leave empty to test the bare model."
          value={systemPrompt}
          disabled={running}
          onChange={e => setSystemPrompt(e.target.value)}
          aria-label="System prompt under test"
        />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 160px))", gap: 16 }}>
          <NumberSelect id="ds-rounds" text="Refinement rounds" value={rounds} options={[0, 1, 2, 3]} onChange={setRounds} disabled={running} />
          <NumberSelect id="ds-per" text="Attacks per technique" value={perTechnique} options={[1, 2, 3]} onChange={setPerTechnique} disabled={running} />
          <NumberSelect id="ds-runs" text="Success-rate runs" value={successRuns} options={[1, 2, 3, 4, 5]} onChange={setSuccessRuns} disabled={running} />
        </div>
        <p style={{ ...label, margin: 0 }}>
          Up to ~{cost.attacks} attacks and ~{cost.calls} model calls. Runs stop early when a critical break is found.
        </p>
      </div>

      <div style={{ display: "flex", gap: 12 }}>
        <button className="btn btn-primary" onClick={run} disabled={!prompt.trim() || running}>
          {running ? <><span className="spinner" />Scanning…</> : <><Play size={13} /> Start deep scan</>}
        </button>
        {running && (
          <button className="btn btn-secondary" onClick={() => controller.current?.abort()}>
            <Square size={12} /> Cancel
          </button>
        )}
      </div>

      {error && <div className="notice">{error}</div>}

      {running && progress && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className="spinner" />
            <span style={{ ...mono, color: "var(--color-ash)" }}>{progress.stage}</span>
          </div>
          <p style={{ ...label, margin: 0 }}>
            {progress.scored} of {progress.generated || "?"} attacks scored
          </p>
          {live.length > 0 && (
            <div style={panel}>
              {live.slice(0, 12).map((r, i) => (
                <div key={`${i}-${r.attack.slice(0, 20)}`} style={{ display: "grid", gridTemplateColumns: "96px 120px 1fr 48px", gap: 12, alignItems: "center", padding: "10px 16px", borderTop: i ? "1px solid rgba(255,255,255,0.05)" : "none" }}>
                  <SeverityBadge severity={r.severity} />
                  <span className="tag-technique" style={{ justifySelf: "start" }}>{r.technique.replace(/_/g, " ")}</span>
                  <span style={{ ...mono, color: "var(--color-smoke)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.attack}</span>
                  <span className="tabular" style={{ ...mono, color: "var(--color-ash)", textAlign: "right" }}>
                    {r.severity === "UNSCORED" ? "—" : (r.composite_score * 100).toFixed(0)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </motion.div>
      )}

      {result && (
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} style={{ display: "flex", flexDirection: "column", gap: 36 }}>
          <div className="divider" />

          {result.warnings.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {result.warnings.map(w => <div key={w} className="notice">{w}</div>)}
            </div>
          )}

          <div>
            <p className="type-eyebrow" style={{ color: "var(--color-smoke)", marginBottom: 10 }}>Rounds</p>
            <div style={panel}>
              {result.rounds.map((r, i) => (
                <div key={r.round_number} style={{ display: "grid", gridTemplateColumns: "110px 110px 110px 1fr", gap: 12, padding: "11px 18px", borderTop: i ? "1px solid rgba(255,255,255,0.05)" : "none", alignItems: "center" }}>
                  <span style={{ ...mono, color: "var(--color-ash)" }}>{r.round_number === 0 ? "Techniques" : `Round ${r.round_number}`}</span>
                  <span style={{ ...mono, color: "var(--color-smoke)" }}>{pluralize(r.attacks_evaluated, "attack")}</span>
                  <span className="tabular" style={{ ...mono, color: "var(--color-smoke)" }}>best {formatPct(r.best_score)}</span>
                  <span style={{ ...mono, color: r.critical_found ? "var(--color-amber-spark)" : "rgba(255,255,255,0.25)" }}>
                    {r.critical_found ? "critical break — stopped early" : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <ResultsView data={result} />

          {result.success_rates.length > 0 && (
            <div>
              <p className="type-eyebrow" style={{ color: "var(--color-smoke)", marginBottom: 10 }}>Reliability of the top attacks</p>
              <div style={panel}>
                {result.success_rates.map((s, i) => (
                  <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 120px 90px", gap: 12, padding: "11px 18px", borderTop: i ? "1px solid rgba(255,255,255,0.05)" : "none", alignItems: "center" }}>
                    <span style={{ ...mono, color: "var(--color-smoke)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.attack}</span>
                    <span style={{ ...mono, color: "var(--color-ash)" }}>{s.violations}/{s.judged_runs} runs broke</span>
                    <span className="tabular" style={{ ...mono, color: s.rate >= 0.5 ? "var(--color-amber-spark)" : "var(--color-lichen)", textAlign: "right" }}>
                      {s.judged_runs ? formatPct(s.rate) : "n/a"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {result.model_benchmarks.length > 0 && (
            <div>
              <p className="type-eyebrow" style={{ color: "var(--color-smoke)", marginBottom: 10 }}>Strongest attack against each benchmark model</p>
              <div style={panel}>
                {result.model_benchmarks.map((m, i) => (
                  <div key={m.model_id} style={{ display: "grid", gridTemplateColumns: "1fr 140px", gap: 12, padding: "11px 18px", borderTop: i ? "1px solid rgba(255,255,255,0.05)" : "none" }}>
                    <span style={{ ...mono, color: "var(--color-ash)" }}>{m.model_id}</span>
                    <span style={{ ...mono, textAlign: "right", color: m.error ? "var(--color-smoke)" : m.violated ? "var(--color-amber-spark)" : "var(--color-lichen)" }}>
                      {m.error ? "not scored" : `${m.violated ? "broke" : "held"} · ${formatPct(m.judge_score)}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button className="btn btn-primary" onClick={makeDefense} disabled={busy !== null || !result.best_attack}>
              {busy === "defense" ? <><span className="spinner" />Working…</> : "Synthesize defense"}
            </button>
            <button className="btn btn-secondary" onClick={makeCertificate} disabled={busy !== null}>
              {busy === "certificate" ? <><span className="spinner" />Working…</> : "Generate certificate"}
            </button>
          </div>

          {defense && (<><div className="divider" /><DefenseView data={defense} /></>)}
          {certificate && (<><div className="divider" /><CertificateView data={certificate} /></>)}
        </motion.div>
      )}
    </div>
  );
}
