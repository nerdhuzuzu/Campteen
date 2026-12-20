import type { ReactNode } from "react";

interface OrderPanelProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function OrderPanel({
  title,
  subtitle,
  action,
  children,
  className = "",
}: OrderPanelProps) {
  return (
    <section
      className={`border border-border bg-card p-5 space-y-4 ${className}`.trim()}
    >
      <div className="flex items-start justify-between gap-3 border-b border-border pb-3.5">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}
