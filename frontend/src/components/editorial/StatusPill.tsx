import type { ReactNode } from "react";

export type StatusTone = "open" | "closed" | "gold" | "muted" | "danger";

interface StatusPillProps {
  tone?: StatusTone;
  children: ReactNode;
  showDot?: boolean;
  className?: string;
}

const TONE_MAP: Record<StatusTone, string> = {
  open: "border-border bg-secondary/80 text-secondary-foreground",
  closed: "border-border bg-muted text-muted-foreground",
  gold: "border-[#d2a447]/40 bg-[#d2a447]/15 text-[#7d5b14] dark:text-[#e6c16d]",
  muted: "border-border bg-card text-muted-foreground",
  danger: "border-destructive/30 bg-destructive/10 text-destructive",
};

const DOT_MAP: Record<StatusTone, string> = {
  open: "bg-[#173E32] dark:bg-[#8ec9ad]",
  closed: "bg-[#686A62]",
  gold: "bg-[#D2A447]",
  muted: "bg-[#686A62]",
  danger: "bg-destructive",
};

export function StatusPill({
  tone = "muted",
  children,
  showDot = false,
  className = "",
}: StatusPillProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-[11px] font-medium tracking-wide ${TONE_MAP[tone]} ${className}`.trim()}
    >
      {showDot && (
        <span className={`h-1.5 w-1.5 rounded-full ${DOT_MAP[tone]}`} />
      )}
      {children}
    </span>
  );
}
