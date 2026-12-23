import { resolveMediaUrl } from "@/lib/api";

export const EDITORIAL_FOOD_ASSETS = {
  thali: "/images/indian-thali.webp",
  chaat: "/images/indian-chaat-bowl.webp",
  riceBowl: "/images/paneer-rice-bowl.webp",
  dosa: "/images/masala-dosa.webp",
  wrapSandwich: "/images/paneer-wrap-sandwich.webp",
  chaiCoffee: "/images/chai-cold-coffee.webp",
} as const;

/**
 * Resolves a menu item's uploaded photo when available, or returns a context-aware
 * Indian studio photograph so dishes never appear with empty broken placeholders.
 */
export function resolveDishPhoto(
  imageUrl?: string | null,
  name?: string | null,
  category?: string | null
): string {
  if (imageUrl) {
    return resolveMediaUrl(imageUrl) || imageUrl;
  }

  const label = `${name || ""} ${category || ""}`.toLowerCase();
  if (label.includes("chai") || label.includes("coffee") || label.includes("tea") || label.includes("beverage") || label.includes("drink")) {
    return EDITORIAL_FOOD_ASSETS.chaiCoffee;
  }
  if (label.includes("dosa") || label.includes("idli") || label.includes("vada") || label.includes("uttapam")) {
    return EDITORIAL_FOOD_ASSETS.dosa;
  }
  if (label.includes("wrap") || label.includes("roll") || label.includes("sandwich") || label.includes("burger")) {
    return EDITORIAL_FOOD_ASSETS.wrapSandwich;
  }
  if (label.includes("samosa") || label.includes("chaat") || label.includes("snack") || label.includes("poha")) {
    return EDITORIAL_FOOD_ASSETS.chaat;
  }
  if (label.includes("rice") || label.includes("bowl") || label.includes("biryani") || label.includes("bhurji") || label.includes("paneer")) {
    return EDITORIAL_FOOD_ASSETS.riceBowl;
  }
  return EDITORIAL_FOOD_ASSETS.thali;
}

export function resolveOutletThumb(
  logoUrl?: string | null,
  type?: string | null
): string {
  if (logoUrl) {
    return resolveMediaUrl(logoUrl) || logoUrl;
  }
  const t = (type || "").toUpperCase();
  if (t === "CAFE") return EDITORIAL_FOOD_ASSETS.chaiCoffee;
  if (t === "FOOD_STALL") return EDITORIAL_FOOD_ASSETS.chaat;
  return EDITORIAL_FOOD_ASSETS.thali;
}
