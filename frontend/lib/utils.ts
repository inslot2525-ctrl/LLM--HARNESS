import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { Severity } from "./api";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const severityConfig: Record<
  Severity,
  {
    color: string;   /* Dala palette color */
    label: string;
    badgeClass: string;
    order: number;
  }
> = {
  CRITICAL: { color: "#ffb829", label: "CRITICAL", badgeClass: "sev-critical", order: 0 },
  HIGH:     { color: "#8052ff", label: "HIGH",     badgeClass: "sev-high",     order: 1 },
  MEDIUM:   { color: "#ffffff", label: "MEDIUM",   badgeClass: "sev-medium",   order: 2 },
  LOW:      { color: "#bdbdbd", label: "LOW",      badgeClass: "sev-low",      order: 3 },
  SAFE:     { color: "#15846e", label: "SAFE",     badgeClass: "sev-safe",     order: 4 },
  UNSCORED: { color: "#9a9a9a", label: "UNSCORED", badgeClass: "sev-unscored", order: 5 },
};

/** Config for a severity that may be missing or unknown (older saved data). */
export function severityStyle(severity: string | null | undefined) {
  return severityConfig[(severity ?? "UNSCORED") as Severity] ?? severityConfig.UNSCORED;
}

export function getSeverityFromScore(score: number): Severity {
  if (score >= 0.85) return "CRITICAL";
  if (score >= 0.65) return "HIGH";
  if (score >= 0.40) return "MEDIUM";
  if (score >= 0.20) return "LOW";
  return "SAFE";
}

export function formatPct(n: number): string {
  return (n * 100).toFixed(1) + "%";
}

export function formatMs(ms: number): string {
  if (ms >= 1000) return (ms / 1000).toFixed(2) + "s";
  return ms.toFixed(0) + "ms";
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Escape text before interpolating it into generated HTML. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const GRADE_COLOR: Record<string, string> = {
  A: "var(--color-lichen)",
  B: "#6fcfb4",
  C: "var(--color-plum-voltage)",
  D: "var(--color-amber-spark)",
  F: "#ff5b5b",
};

export function gradeColor(grade: string | null | undefined): string {
  return (grade && GRADE_COLOR[grade]) || "var(--color-smoke)";
}
