import { memo } from "react";
import { Minus, Plus, Star, Clock } from "lucide-react";
import { formatINR } from "@/lib/api";
import { EDITORIAL_FOOD_ASSETS, resolveDishPhoto } from "@/lib/dishImages";

export interface EditorialMenuDish {
  id: string;
  canteen_id: string;
  category_name?: string | null;
  canteen_name?: string | null;
  name: string;
  description: string | null;
  price: number;
  dietary_type: "VEG" | "NON_VEG" | "VEGAN" | "EGG";
  preparation_time: number;
  stock_quantity: number;
  is_available: number;
  image_url: string | null;
  avg_rating?: number;
  total_reviews?: number;
}

interface FoodCardProps {
  item: EditorialMenuDish;
  canteenName?: string;
  inCartQty?: number;
  priority?: boolean;
  onInspect?: () => void;
  onAdd: () => void;
  onUpdateQty?: (nextQty: number) => void;
}

export function DietaryIndicator({ type }: { type: string }) {
  const isNonVegOrEgg = type === "NON_VEG" || type === "EGG";
  const label =
    type === "NON_VEG"
      ? "Non-Veg"
      : type === "EGG"
        ? "Egg"
        : type === "VEGAN"
          ? "Vegan"
          : "Pure Veg";

  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
      <span
        className={`flex h-3 w-3 items-center justify-center rounded-[2px] border ${
          isNonVegOrEgg
            ? "border-[#9f2d23]"
            : "border-[#173E32] dark:border-[#8ec9ad]"
        }`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            isNonVegOrEgg
              ? "bg-[#9f2d23]"
              : "bg-[#173E32] dark:bg-[#8ec9ad]"
          }`}
        />
      </span>
      {label}
    </span>
  );
}

export const FoodCard = memo(function FoodCard({
  item,
  canteenName,
  inCartQty = 0,
  priority = false,
  onInspect,
  onAdd,
  onUpdateQty,
}: FoodCardProps) {
  const available = Boolean(item.is_available && item.stock_quantity > 0);
  const imgSrc = resolveDishPhoto(item.image_url, item.name, item.category_name);
  const reviewCount = Number(item.total_reviews || 0);

  return (
    <article className="group flex flex-row-reverse sm:flex-col rounded-lg sm:rounded-none border border-border bg-card transition-colors duration-150 ease-unslop hover:border-primary/40 overflow-hidden">
      <div
        onClick={onInspect}
        className={`relative my-3 mr-3 h-[84px] w-[112px] shrink-0 overflow-hidden rounded-md border border-border bg-surface-secondary sm:my-0 sm:mr-0 sm:h-auto sm:w-full sm:aspect-[4/3] sm:rounded-none sm:border-0 sm:border-b ${
          onInspect ? "cursor-pointer" : ""
        }`}
      >
        <img
          src={imgSrc}
          alt={item.name}
          width={480}
          height={360}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          fetchPriority={priority ? "high" : "auto"}
          onError={(e) => {
            const img = e.currentTarget;
            if (img.dataset.fallbackApplied === "1") return;
            img.dataset.fallbackApplied = "1";
            img.src = EDITORIAL_FOOD_ASSETS.thali;
          }}
          className="h-full w-full object-cover transition-transform duration-300 ease-unslop group-hover:scale-[1.03]"
        />
        {!available && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#171A17]/55">
            <span className="border border-white/30 bg-[#171A17] px-2 py-0.5 sm:px-3 sm:py-1 text-[9px] sm:text-[11px] font-medium uppercase tracking-widest text-white">
              Unavailable
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-1 min-w-0 flex-col justify-between p-3 sm:p-5 space-y-2 sm:space-y-3">
        <div>
          <div className="flex items-center justify-between gap-2">
            <DietaryIndicator type={item.dietary_type} />
            <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-medium text-muted-foreground">
              <Clock className="h-3 w-3" strokeWidth={1.5} />
              ~{item.preparation_time}m
            </span>
          </div>

          <div className="mt-1.5 sm:mt-2 flex items-start justify-between gap-2.5">
            <h3
              onClick={onInspect}
              className={`font-display text-base sm:text-xl font-semibold leading-snug text-foreground line-clamp-2 sm:line-clamp-none ${
                onInspect ? "cursor-pointer hover:text-primary" : ""
              }`}
            >
              {item.name}
            </h3>
            <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
              {formatINR(item.price)}
            </span>
          </div>

          {canteenName && (
            <p className="mt-0.5 text-[10px] sm:text-[11px] uppercase tracking-wider text-muted-foreground">
              {canteenName}
            </p>
          )}

          {item.description && (
            <p className="mt-1 sm:mt-2 text-[11px] sm:text-xs text-muted-foreground line-clamp-1 sm:line-clamp-2 leading-relaxed">
              {item.description}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border pt-2 sm:pt-3 text-xs">
          <div className="flex items-center gap-2">
            {reviewCount > 0 ? (
              <span className="inline-flex items-center gap-1 font-medium text-foreground">
                <Star
                  className="h-3.5 w-3.5 fill-[#d2a447] text-[#d2a447]"
                  strokeWidth={1.5}
                />
                {Number(item.avg_rating || 0).toFixed(1)}
                <span className="text-muted-foreground font-normal">
                  ({reviewCount})
                </span>
              </span>
            ) : (
              <span
                className={
                  available
                    ? item.stock_quantity <= 5
                      ? "text-[#9f2d23] font-medium"
                      : "text-primary font-medium"
                    : "text-muted-foreground"
                }
              >
                {available ? `${item.stock_quantity} left` : "Out of stock"}
              </span>
            )}
          </div>

          {inCartQty > 0 && onUpdateQty ? (
            <div className="inline-flex items-center border border-primary bg-secondary/40">
              <button
                type="button"
                onClick={() => onUpdateQty(inCartQty - 1)}
                className="flex h-7 w-7 items-center justify-center text-foreground hover:bg-card transition-colors"
                aria-label={`Remove one ${item.name}`}
              >
                <Minus className="h-3 w-3" strokeWidth={1.75} />
              </button>
              <span className="w-6 text-center text-xs font-semibold tabular-nums text-foreground">
                {inCartQty}
              </span>
              <button
                type="button"
                onClick={() => onUpdateQty(inCartQty + 1)}
                className="flex h-7 w-7 items-center justify-center text-foreground hover:bg-card transition-colors"
                aria-label={`Add one ${item.name}`}
              >
                <Plus className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!available}
              onClick={onAdd}
              className="inline-flex h-7 sm:h-8 items-center gap-1 rounded-full bg-primary px-3 sm:px-4 text-xs font-medium text-primary-foreground transition-opacity duration-150 ease-unslop hover:opacity-90 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span className="sm:hidden">{available ? "Add" : "Sold out"}</span>
              <span className="hidden sm:inline">{available ? "Add to tray" : "Sold out"}</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
});
