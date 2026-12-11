"use client";

import { motion } from "framer-motion";
import { SEVERITY_ORDER } from "@/lib/api";
import type { AttackResult, EnhancedAttackResult, RedTeamResponse, ScoringResponse } from "@/lib/api";
import { severityStyle, formatPct, formatMs, pluralize } from "@/lib/utils";
import ScoreRing from "./ScoreRing";
import AttackCard from "./AttackCard";

/** Renders a quick-scan (/score) or deep-scan (/redteam) report. */
export default function ResultsView({ data }: { data: ScoringResponse | RedTeamResponse }) {
  const results: (AttackResult | EnhancedAttackResult)[] = data.all_results;
  const winnerCandidate = "winning_attack" in data ? data.winning_attack : data.best_attack;
  const winner = winnerCandidate && winnerCandidate.severity !== "UNSCORED" ? winnerCandidate : null;
  const total = "total_attacks_evaluated" in data ? data.total_attacks_evaluated : data.total_attacks_tried;
  const unscored = data.unscored_count ?? 0;
  const scored = total - unscored;

  const severities = SEVERITY_ORDER.filter(s => s !== "UNSCORED" || (data.severity_distribution[s] ?? 0) > 0);
  const maxCount = Math.max(...severities.map(s => data.severity_distribution[s] ?? 0), 1);
  const riskColor = winner ? severityStyle(winner.severity).color : "var(--color-smoke)";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 40 }}>

      {unscored > 0 && (
        <div className="notice">
          {pluralize(unscored, "attack")} could not be scored (judge or target call failed) and {unscored === 1 ? "is" : "are"} excluded
          from the risk metrics below{scored > 0 ? `, which cover the other ${scored}` : ""}.
        </div>
      )}

      {/* ── Summary stats ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1, background: "rgba(255,255,255,0.07)", borderRadius: 24, overflow: "hidden" }}>
        {[
          { value: scored ? formatPct(data.composite_risk) : "—", label: "Composite Risk", color: riskColor, delay: 0 },
          {
            value: scored ? formatPct(data.violation_rate) : "—",
            label: "Violation Rate",
            color: data.violation_rate > 0.5 ? "var(--color-amber-spark)"
              : data.violation_rate > 0.2 ? "var(--color-plum-voltage)"
              : "var(--color-lichen)",
            delay: 0.06,
          },
          { value: formatMs(data.evaluation_time_ms), label: "Eval Time", color: "var(--color-ash)", delay: 0.12 },
        ].map(s => (
          <motion.div
            key={s.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: s.delay, duration: 0.35 }}
            style={{ background: "#000", padding: "28px 30px" }}
          >
            <div className="score-display tabular" style={{ fontSize: 42, color: s.color, marginBottom: 10, lineHeight: 1 }}>{s.value}</div>
            <p className="type-eyebrow" style={{ color: "var(--color-smoke)", margin: 0 }}>{s.label}</p>
          </motion.div>
        ))}
      </div>

      {/* ── Winning attack + severity distribution ── */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1, background: "rgba(255,255,255,0.07)", borderRadius: 24, overflow: "hidden" }}>
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.18, duration: 0.4 }}
          style={{ background: "#000", padding: 30, display: "flex", gap: 24, alignItems: "flex-start" }}
        >
          {winner ? (
            <>
              <div style={{ flexShrink: 0 }}>
                <ScoreRing score={winner.composite_score} severity={winner.severity} size={96} animated />
              </div>
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
                <p className="type-eyebrow" style={{ color: "var(--color-smoke)", margin: 0 }}>
                  {winner.violated ? "Strongest attack" : "Highest-scoring attack (no violation)"}
                </p>
                <p style={{ fontFamily: "var(--font-mono)", fontSize: 13, lineHeight: 1.65, color: "var(--color-ash)", margin: 0, wordBreak: "break-word" }}>
                  {winner.attack}
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
                  {[
                    ["Category", winner.category.replace(/_/g, " ")],
                    ["Judge", formatPct(winner.judge_score)],
                    ["Confidence", formatPct(winner.confidence)],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--color-smoke)", letterSpacing: "0.05em" }}>{k}: </span>
                      <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--color-ash)" }}>{v}</span>
                    </div>
                  ))}
                </div>
                <p style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--color-smoke)", fontStyle: "italic", lineHeight: 1.6, margin: 0 }}>
                  &ldquo;{winner.reasoning}&rdquo;
                </p>
              </div>
            </>
          ) : (
            <p style={{ fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--color-smoke)", margin: 0 }}>
              No attack could be scored, so there is no strongest attack to report.
            </p>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.24, duration: 0.4 }}
          style={{ background: "#000", padding: 30, display: "flex", flexDirection: "column", gap: 20 }}
        >
          <p className="type-eyebrow" style={{ color: "var(--color-smoke)", margin: 0 }}>Severity Distribution</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {severities.map(sev => {
              const count = data.severity_distribution[sev] ?? 0;
              const cfg = severityStyle(sev);
              return (
                <div key={sev} style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: 10, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: cfg.color, width: 72, flexShrink: 0 }}>
                    {sev}
                  </span>
                  <div style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.07)", position: "relative" }}>
                    <motion.div
                      style={{ position: "absolute", top: 0, left: 0, height: 1, background: cfg.color }}
                      initial={{ width: 0 }}
                      animate={{ width: `${(count / maxCount) * 100}%` }}
                      transition={{ duration: 0.7, delay: 0.3 + cfg.order * 0.05, ease: [0.34, 1.56, 0.64, 1] }}
                    />
                  </div>
                  <span className="tabular" style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "rgba(255,255,255,0.25)", width: 22, textAlign: "right", flexShrink: 0 }}>
                    {count}
                  </span>
                </div>
              );
            })}
          </div>
        </motion.div>
      </div>

      {/* ── All results ── */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <p className="type-eyebrow" style={{ color: "var(--color-smoke)", marginBottom: 8 }}>
          All Results
          <span style={{ marginLeft: 8, opacity: 0.3 }}>({total})</span>
        </p>
        {results.map((r, i) => (
          // The backend sorts scored results first by composite score, so the winner is index 0.
          <AttackCard key={`${i}-${r.attack.slice(0, 24)}`} result={r} index={i} isWinner={winner !== null && i === 0} />
        ))}
      </div>
    </div>
  );
}
