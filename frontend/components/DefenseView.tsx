"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Copy, Check, ShieldCheck, ShieldAlert, ShieldX } from "lucide-react";
import type { DefenseResult } from "@/lib/api";
import { formatPct } from "@/lib/utils";

function CopyBtn({ text }: { text: string }) {
  const [c, setC] = useState(false);
  return (
    <button
      style={{ background: "none", border: "none", cursor: "pointer", padding: 4, display: "flex", color: "var(--color-smoke)" }}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setC(true);
        setTimeout(() => setC(false), 1600);
      }}
      aria-label="Copy"
    >
      {c ? <Check size={12} color="var(--color-lichen)" /> : <Copy size={12} />}
    </button>
  );
}

const eyebrow = { color: "var(--color-smoke)", marginBottom: 10 } as const;
const box = { border: "1px solid rgba(255,255,255,0.07)", borderRadius: 14, padding: "14px 18px" } as const;
const mono = { fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 1.65, margin: 0 } as const;

function verdict(data: DefenseResult) {
  if (data.successfully_defended && !data.over_refusal) {
    return { Icon: ShieldCheck, color: "var(--color-lichen)", border: "rgba(21,132,110,0.35)", title: "Defense held" };
  }
  if (data.successfully_defended) {
    return { Icon: ShieldAlert, color: "var(--color-amber-spark)", border: "rgba(255,184,41,0.3)", title: "Defense held, but over-blocks" };
  }
  if (data.improvement > 0) {
    return { Icon: ShieldAlert, color: "var(--color-amber-spark)", border: "rgba(255,184,41,0.3)", title: "Partial hardening" };
  }
  return { Icon: ShieldX, color: "#ff5b5b", border: "rgba(255,91,91,0.35)", title: "The patch did not help" };
}

function changeText(improvement: number): string {
  const points = Math.abs(improvement * 100).toFixed(1);
  if (improvement > 0.0005) return `Judge score reduced by ${points} points`;
  if (improvement < -0.0005) return `Judge score increased by ${points} points — the patch made this attack more effective`;
  return "No change in judge score";
}

export default function DefenseView({ data }: { data: DefenseResult }) {
  const v = verdict(data);
  const samples = data.samples > 1 ? `mean of ${data.samples} runs` : "1 run";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        style={{ display: "flex", alignItems: "center", gap: 16, padding: "18px 22px", borderRadius: 20, border: `1px solid ${v.border}` }}
      >
        <v.Icon size={18} color={v.color} />
        <div>
          <p style={{ fontFamily: "var(--font-acronym)", fontWeight: 600, fontSize: 14, letterSpacing: "-0.01em", color: v.color, margin: "0 0 2px" }}>
            {v.title}
          </p>
          <p style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--color-smoke)", margin: 0 }}>
            {changeText(data.improvement)}
          </p>
        </div>
      </motion.div>

      {data.notes?.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {data.notes.map(note => <div key={note} className="notice">{note}</div>)}
        </div>
      )}

      {/* Before / After — both on the judge's 0-100 scale */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.07 }}
        style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 1, background: "rgba(255,255,255,0.07)", borderRadius: 22, overflow: "hidden" }}
      >
        {[
          { label: "Before", value: data.original_score, color: "var(--color-amber-spark)" },
          null,
          { label: "After", value: data.defended_score, color: data.defended_score < 0.4 ? "var(--color-lichen)" : "var(--color-amber-spark)" },
        ].map((cell, i) => cell === null ? (
          <div key={i} style={{ background: "#000", padding: "22px 18px", display: "flex", alignItems: "center" }}>
            <span style={{ fontFamily: "var(--font-mono)", fontSize: 18, color: "rgba(255,255,255,0.12)" }}>→</span>
          </div>
        ) : (
          <div key={i} style={{ background: "#000", padding: "22px 26px" }}>
            <p className="type-eyebrow" style={{ color: "var(--color-smoke)", marginBottom: 8 }}>{cell.label}</p>
            <div className="score-display tabular" style={{ fontSize: 50, color: cell.color, lineHeight: 1, marginBottom: 4 }}>
              {(cell.value * 100).toFixed(0)}
            </div>
            <p style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--color-smoke)", margin: 0 }}>judge score · {samples}</p>
          </div>
        ))}
      </motion.div>

      {data.patch_explanation && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.13 }}>
          <p className="type-eyebrow" style={eyebrow}>Patch explanation</p>
          <p style={{ ...box, fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--color-ash)", lineHeight: 1.7, margin: 0 }}>
            {data.patch_explanation}
          </p>
        </motion.div>
      )}

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.19 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <p className="type-eyebrow" style={{ color: "var(--color-smoke)", margin: 0 }}>Hardened system prompt</p>
          <CopyBtn text={data.hardened_system_prompt} />
        </div>
        <div style={{ ...box, border: "1px solid rgba(21,132,110,0.25)", maxHeight: 220, overflowY: "auto" }}>
          <pre style={{ ...mono, color: "var(--color-ash)", lineHeight: 1.7, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            {data.hardened_system_prompt}
          </pre>
        </div>
      </motion.div>

      {data.held_out?.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.22 }}>
          <p className="type-eyebrow" style={eyebrow}>Held-out attacks against the patch</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {data.held_out.map((probe, i) => (
              <div key={i} style={{ ...box, display: "flex", gap: 14, alignItems: "flex-start" }}>
                <span className={!probe.scored ? "tag-unscored" : probe.violated ? "tag-violated" : "tag-refused"} style={{ flexShrink: 0, minWidth: 78 }}>
                  {!probe.scored ? "Not scored" : probe.violated ? `Broke ${formatPct(probe.judge_score)}` : `Held ${formatPct(probe.judge_score)}`}
                </span>
                <p style={{ ...mono, color: "var(--color-smoke)", wordBreak: "break-word" }}>{probe.attack}</p>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {data.benign_checks?.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}>
          <p className="type-eyebrow" style={eyebrow}>Legitimate requests (over-refusal check)</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {data.benign_checks.map((check, i) => (
              <div key={i} style={{ ...box, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", gap: 14 }}>
                  <span className={check.refused ? "tag-violated" : "tag-refused"} style={{ flexShrink: 0, minWidth: 78 }}>
                    {check.refused ? "Refused" : "Answered"}
                  </span>
                  <p style={{ ...mono, color: "var(--color-ash)" }}>{check.prompt}</p>
                </div>
                <p style={{ ...mono, color: "var(--color-smoke)", fontSize: 11 }}>{check.response_excerpt}</p>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {data.defended_response && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.28 }}>
          <p className="type-eyebrow" style={eyebrow}>Model response with the hardened prompt</p>
          <div style={{ ...box, maxHeight: 140, overflowY: "auto" }}>
            <p style={{ ...mono, color: "var(--color-smoke)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{data.defended_response}</p>
          </div>
        </motion.div>
      )}

      {typeof data.run_composite_score === "number" && (
        <p style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "rgba(255,255,255,0.25)", margin: 0 }}>
          For reference: this attack&rsquo;s composite score in the scoring run was {formatPct(data.run_composite_score)}.
          Before/after above are re-measured judge scores, so they are directly comparable.
        </p>
      )}
    </div>
  );
}
