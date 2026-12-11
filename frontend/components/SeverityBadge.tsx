import { cn, severityStyle } from "@/lib/utils";
import type { Severity } from "@/lib/api";

interface SeverityBadgeProps {
  severity: Severity | string | null | undefined;
  className?: string;
}

export default function SeverityBadge({ severity, className }: SeverityBadgeProps) {
  const style = severityStyle(severity);
  return <span className={cn("sev-badge", style.badgeClass, className)}>{style.label}</span>;
}
