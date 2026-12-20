import type { ReactNode } from "react";

interface SectionHeaderProps {
  number?: string;
  title: string;
  subtitle?: string;
  kicker?: string;
  align?: "left" | "center";
  rightSlot?: ReactNode;
  className?: string;
}

export function SectionHeader({
  number,
  title,
  subtitle,
  kicker,
  align = "left",
  rightSlot,
  className = "",
}: SectionHeaderProps) {
  if (align === "center") {
    return (
      <div className={`text-center max-w-2xl mx-auto space-y-2 ${className}`.trim()}>
        {kicker && <p className="editorial-kicker">{kicker}</p>}
        <h2 className="font-display text-3xl sm:text-4xl lg:text-[2.65rem] font-medium uppercase tracking-[0.02em] leading-[1.08] text-foreground">
          {number ? (
            <span className="text-muted-foreground font-normal mr-2.5">
              {number} ·
            </span>
          ) : null}
          {title}
        </h2>
        {subtitle && (
          <p className="text-sm text-muted-foreground leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      className={`flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4 ${className}`.trim()}
    >
      <div className="space-y-1.5 max-w-2xl">
        {kicker && <p className="editorial-kicker">{kicker}</p>}
        <h2 className="font-display text-2xl sm:text-4xl font-medium uppercase tracking-[0.02em] leading-[1.08] text-foreground">
          {number ? (
            <span className="text-muted-foreground font-normal mr-2">
              {number} ·
            </span>
          ) : null}
          {title}
        </h2>
        {subtitle && (
          <p className="text-sm text-muted-foreground leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {rightSlot && <div className="shrink-0">{rightSlot}</div>}
    </div>
  );
}
