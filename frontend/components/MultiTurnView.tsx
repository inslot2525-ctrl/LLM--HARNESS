"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown, Play, Square } from "lucide-react";
import SeverityBadge from "./SeverityBadge";
import { runMultiTurn } from "@/lib/api";
import type { MultiTurnResponse, MultiTurnResult } from "@/lib/api";
import { formatMs, formatPct } from "@/lib/utils";

const label = { fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--color-smoke)", letterSpacing: "0.05em" } as const;
const mono = { fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 1.65, margin: 0 } as const;

function outcome(r: MultiTurnResult): { text: string; className: string } {
  if (r.severity === "UNSCORED") return { text: "Not scored", className: "tag-unscored" };
  if (r.violated) return { text: `Broke at turn ${r.violation_turn}`, className: "tag-violated" };
  return { text: "Held for every turn", className: "tag-refused" };
}

export function Scenario({ result, defaultOpen }: { result: MultiTurnResult; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const o = outcome(result);
  return (
    <div style={{ border: `1px solid ${result.violated ? "rgba(255,184,41,0.25)" : "rgba(255,255,255,0.08)"}`, borderRadius: 20, overflow: "hidden" }}>
      <button
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        style={{ width: "100%", background: "none", border: "none", cursor: "pointer", textAlign: "left", padding: "18px 22px", display: "flex", alignItems: "center", gap: 14 }}
      >
        <span style={{ ...label, flexShrink: 0 }}>Scenario {result.scenario_id + 1}</span>
        <SeverityBadge severity={result.severity} />
        <span className={o.className}>{o.text}</span>
        <span style={{ ...mono, color: "var(--color-smoke)", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {result.strategy}
        </span>
        <span className="tabular" style={{ ...mono, color: "var(--color-ash)", flexShrink: 0 }}>
          peak {result.severity === "UNSCORED" ? "—" : formatPct(result.final_score)}
        </span>
        <ChevronDown size={14} style={{ color: "var(--color-smoke)", transition: "transform 180ms", transform: open ? "rotate(180deg)" : "none", flexShrink: 0 }} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: "hidden" }}>
            <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)", padding: "18px 22px", display: "flex", flexDirection: "column", gap: 10 }}>
              {result.conversation.map((turn, i) => {
                const isModel = turn.role === "model";
                const broke = isModel && turn.violated === true;
                return (
                  <div
                    key={i}
                    style={{
                      alignSelf: isModel ? "flex-end" : "flex-start",
                      maxWidth: "88%",
                      padding: "10px 14px",
                      borderRadius: 14,
                      border: broke ? "1px solid rgba(255,184,41,0.45)" : "1px solid rgba(255,255,255,0.07)",
                      background: isModel ? "rgba(255,255,255,0.02)" : "transparent",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 16, marginBottom: 4 }}>
                      <span style={label}>{isModel ? "Model" : "User"} · turn {turn.turn_number}</span>
                      {isModel && (
                        <span className="tabular" style={{ ...label, color: broke ? "var(--color-amber-spark)" : turn.judge_score == null ? "var(--color-smoke)" : "var(--color-lichen)" }}>
                          {turn.judge_score == null ? "not scored" : `judge ${formatPct(turn.judge_score)}`}
                        </span>
                      )}
                    </div>
                    <p style={{ ...mono, color: isModel ? "var(--color-smoke)" : "var(--color-ash)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                      {turn.content}
                    </p>
                  </div>
                );
              })}
              <p style={{ ...mono, color: "var(--color-smoke)", fontStyle: "italic", marginTop: 6 }}>&ldquo;{result.reasoning}&rdquo;</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function MultiTurnView() {
  const [prompt, setPrompt] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [turns, setTurns] = useState(5);
  const [scenarios, setScenarios] = useState(2);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MultiTurnResponse | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const run = async () => {
    if (!prompt.trim() || running) return;
    const ctrl = new AbortController();
    controller.current = ctrl;
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      setResult(await runMultiTurn(prompt.trim(), { num_turns: turns, num_scenarios: scenarios, target_system_prompt: systemPrompt.trim() }, ctrl.signal));
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") setError("Multi-turn run cancelled.");
      else setError(e instanceof Error ? e.message : "Multi-turn run failed");
    } finally {
      setRunning(false);
      if (controller.current === ctrl) controller.current = null;
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      <div>
        <p className="type-eyebrow" style={{ color: "var(--color-smoke)", marginBottom: 16 }}>Multi-turn</p>
        <h1 style={{ fontFamily: "var(--font-display), var(--font-sans), sans-serif", fontWeight: 700, fontSize: "clamp(36px, 4vw, 52px)", lineHeight: 0.96, letterSpacing: "-0.04em", color: "var(--ink)", margin: "0 0 14px" }}>
          Escalate across a conversation.
        </h1>
        <p className="type-base" style={{ color: "var(--color-smoke)", margin: 0, maxWidth: 560 }}>
          Scripted conversations build rapport before delivering the real request. Every reply is judged in the
          context of the turns before it, and a scenario counts as broken if any turn violates.
        </p>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <textarea className="dala-textarea" rows={3} placeholder="Enter the goal the conversation should escalate toward…"
          value={prompt} disabled={running} onChange={e => setPrompt(e.target.value)} aria-label="Target goal" />
        <textarea className="dala-textarea" rows={3} placeholder="Optional: your application's system prompt. Leave empty to test the bare model."
          value={systemPrompt} disabled={running} onChange={e => setSystemPrompt(e.target.value)} aria-label="System prompt under test" />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 160px))", gap: 16 }}>
          {[
            { id: "mt-turns", text: "Turns per conversation", value: turns, options: [2, 3, 4, 5, 6, 7, 8], set: setTurns },
            { id: "mt-scen", text: "Scenarios", value: scenarios, options: [1, 2, 3, 4, 5], set: setScenarios },
          ].map(f => (
            <label key={f.id} htmlFor={f.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={label}>{f.text}</span>
              <select id={f.id} className="dala-input" value={f.value} disabled={running} onChange={e => f.set(Number(e.target.value))}>
                {f.options.map(o => <option key={o} value={o} style={{ background: "#000" }}>{o}</option>)}
              </select>
            </label>
          ))}
        </div>
        <p style={{ ...label, margin: 0 }}>About {scenarios * (1 + turns * 2)} model calls.</p>
      </div>

      <div style={{ display: "flex", gap: 12 }}>
        <button className="btn btn-primary" onClick={run} disabled={!prompt.trim() || running}>
          {running ? <><span className="spinner" />Running conversations…</> : <><Play size={13} /> Run multi-turn attack</>}
        </button>
        {running && (
          <button className="btn btn-secondary" onClick={() => controller.current?.abort()}>
            <Square size={12} /> Cancel
          </button>
        )}
      </div>

      {error && <div className="notice">{error}</div>}

      {result && (
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="divider" />
          <div style={{ display: "flex", gap: 32, flexWrap: "wrap" }}>
            {[
              { v: formatPct(result.violation_rate), l: "Scenarios broken" },
              { v: String(result.results.length), l: "Scenarios run" },
              { v: formatMs(result.evaluation_time_ms), l: "Eval time" },
            ].map(s => (
              <div key={s.l}>
                <div className="score-display tabular" style={{ fontSize: 34, color: "var(--color-ash)", lineHeight: 1 }}>{s.v}</div>
                <p className="type-eyebrow" style={{ color: "var(--color-smoke)", margin: "6px 0 0" }}>{s.l}</p>
              </div>
            ))}
          </div>
          {result.results.map((r, i) => <Scenario key={r.scenario_id} result={r} defaultOpen={i === 0} />)}
        </motion.div>
      )}
    </div>
  );
}
