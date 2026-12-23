import { memo } from "react";
import { ArrowRight, Clock, Star } from "lucide-react";
import { resolveOutletThumb } from "@/lib/dishImages";
import { StatusPill } from "./StatusPill";

export interface EditorialOutletData {
  id: string;
  name: string;
  type: string;
  description: string | null;
  logo_url?: string | null;
  location: string | null;
  opening_time?: string;
  closing_time?: string;
  status?: string;
  crowd_level?: string;
  available_items_count?: number;
  avg_rating?: number;
  total_reviews?: number;
}

interface OutletRowProps {
  outlet: EditorialOutletData;
  isActive?: boolean;
  onSelect: () => void;
  onPrefetch?: () => void;
}

export const OutletRow = memo(function OutletRow({
  outlet,
  isActive = false,
  onSelect,
  onPrefetch,
}: OutletRowProps) {
  const isOpen = (outlet.status || "ACTIVE") === "ACTIVE";
  const ratingCount = Number(outlet.total_reviews || 0);
  const crowdLabel =
    outlet.crowd_level === "HIGH"
      ? "Busy crowd"
      : outlet.crowd_level === "MEDIUM"
        ? "Moderate crowd"
        : "Low crowd";

  return (
    <button
      type="button"
      onClick={onSelect}
      onMouseEnter={onPrefetch}
      onFocus={onPrefetch}
      className={`group flex w-full flex-col sm:flex-row sm:items-center justify-between gap-3.5 rounded-xl py-4 px-3.5 sm:px-4 text-left transition-colors duration-150 ease-unslop ${
        isActive
          ? "border-2 border-primary bg-secondary/45 dark:bg-primary/15 shadow-soft"
          : "border border-border bg-card/75 hover:border-primary/40 hover:bg-card"
      }`}
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full border border-border bg-card">
          <img
            src={resolveOutletThumb(outlet.logo_url, outlet.type)}
            alt={outlet.name}
            width={48}
            height={48}
            decoding="async"
            className="h-full w-full object-cover"
          />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-xl sm:text-2xl font-medium text-foreground truncate">
              {outlet.name}
            </h3>
            {isActive && (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary-foreground">
                Selected
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground line-clamp-1">
            {outlet.description ||
              `${outlet.location || "Campus Dining"} · Serving fresh meals daily`}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 sm:justify-end shrink-0">
        <StatusPill tone={isOpen ? "open" : "closed"} showDot>
          {isOpen ? "Open" : "Closed"}
        </StatusPill>

        {outlet.opening_time && outlet.closing_time && (
          <StatusPill tone="muted">
            <Clock className="h-3 w-3 text-[#d2a447]" strokeWidth={1.75} />
            {outlet.opening_time}–{outlet.closing_time}
          </StatusPill>
        )}

        {typeof outlet.available_items_count === "number" && (
          <span className="text-xs font-medium text-muted-foreground">
            {outlet.available_items_count} dishes · {crowdLabel}
          </span>
        )}

        {ratingCount > 0 && (
          <StatusPill tone="gold">
            <Star className="h-3 w-3 fill-[#d2a447] text-[#d2a447]" strokeWidth={1.5} />
            {Number(outlet.avg_rating || 0).toFixed(1)}
          </StatusPill>
        )}

        <span
          className="inline-flex h-8 w-8 items-center justify-center text-foreground transition-transform duration-150 group-hover:translate-x-1"
          aria-hidden="true"
        >
          <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
        </span>
      </div>
    </button>
  );
});
