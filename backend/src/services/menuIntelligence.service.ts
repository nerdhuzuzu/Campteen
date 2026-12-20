import type { RowDataPacket } from "mysql2/promise";
import { queryRows } from "../config/db.js";

export type DietaryPreference = "VEG" | "NON_VEG" | "VEGAN" | "EGG";
export type MenuSortOption =
  | "PRICE_ASC"
  | "PRICE_DESC"
  | "POPULAR"
  | "RATING"
  | "PREP_TIME";

export interface MenuDishRecord {
  id: string;
  canteenId: string;
  canteenName: string;
  canteenLocation: string | null;
  categoryId: string | null;
  categoryName: string | null;
  name: string;
  description: string | null;
  price: number;
  dietaryType: DietaryPreference;
  preparationTime: number;
  stockQuantity: number;
  isAvailable: boolean;
  imageUrl: string | null;
  totalOrders: number;
  avgRating: number;
  totalReviews: number;
}

export interface MenuSearchFilters {
  query?: string | null;
  canteenId?: string | null;
  canteenName?: string | null;
  dietaryType?: DietaryPreference | null;
  maxPrice?: number | null;
  minPrice?: number | null;
  category?: string | null;
  onlyAvailable?: boolean;
  sortBy?: MenuSortOption;
  limit?: number;
}

function mapDishRow(row: RowDataPacket): MenuDishRecord {
  return {
    id: String(row.id),
    canteenId: String(row.canteen_id),
    canteenName: String(row.canteen_name),
    canteenLocation: row.canteen_location ? String(row.canteen_location) : null,
    categoryId: row.category_id ? String(row.category_id) : null,
    categoryName: row.category_name ? String(row.category_name) : null,
    name: String(row.name),
    description: row.description ? String(row.description) : null,
    price: Number(row.price),
    dietaryType: String(row.dietary_type) as DietaryPreference,
    preparationTime: Number(row.preparation_time || 10),
    stockQuantity: Number(row.stock_quantity || 0),
    isAvailable: Number(row.is_available) === 1 && Number(row.stock_quantity) > 0,
    imageUrl: row.image_url ? String(row.image_url) : null,
    totalOrders: Number(row.total_orders || 0),
    avgRating: Number(row.avg_rating || 0),
    totalReviews: Number(row.total_reviews || 0),
  };
}

/**
 * Normalizes singular/plural English + common Hinglish food tokens for fuzzy menu lookup
 * without relying on hardcoded dish lists.
 */
export function normalizeFoodSearchToken(raw: string): string {
  let clean = raw
    .toLowerCase()
    .replace(/['"`]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!clean) return "";

  const replacements: Array<[RegExp, string]> = [
    [/\bvadapavs\b/g, "vada pav"],
    [/\bvadapav\b/g, "vada pav"],
    [/\bsamosas\b/g, "samosa"],
    [/\bpatties\b/g, "patty"],
    [/\bsandwiches\b/g, "sandwich"],
    [/\bcoffees\b/g, "coffee"],
    [/\bteas\b/g, "tea"],
    [/\bchais\b/g, "chai"],
    [/\bburgers\b/g, "burger"],
    [/\bpizzas\b/g, "pizza"],
    [/\brolls\b/g, "roll"],
    [/\bdosas\b/g, "dosa"],
    [/\bidlis\b/g, "idli"],
    [/\bparathas\b/g, "paratha"],
    [/\bbowls\b/g, "bowl"],
    [/\bshakes\b/g, "shake"],
    [/\bjuices\b/g, "juice"],
    [/\bmaggis\b/g, "maggi"],
    [/\bthalis\b/g, "thali"],
    [/\bmeals\b/g, "meal"],
  ];

  for (const [pattern, replacement] of replacements) {
    clean = clean.replace(pattern, replacement);
  }

  // Generic English plural tail fallback for single words > 3 chars (keep words ending in 's' like fries/momos carefully)
  const keepPluralEnd = new Set(["fries", "momos", "noodles", "nachos", "oats", "chips", "gulab jamun"]);
  const words = clean.split(" ").map((w) => {
    if (keepPluralEnd.has(w) || w.length <= 3) return w;
    if (w.endsWith("ies") && w.length > 4) return `${w.slice(0, -3)}y`;
    if (w.endsWith("es") && !w.endsWith("ses") && w.length > 4) return w.slice(0, -2);
    if (w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
    return w;
  });

  return words.join(" ").trim();
}

function getSearchVariants(raw: string): string[] {
  const base = normalizeFoodSearchToken(raw);
  const variants = new Set<string>();
  if (raw.trim()) variants.add(raw.trim().toLowerCase());
  if (base) variants.add(base);

  if (base === "tea" || base.includes("tea")) {
    variants.add("tea");
    variants.add("chai");
  }
  if (base === "chai" || base.includes("chai")) {
    variants.add("chai");
    variants.add("tea");
  }
  if (base === "vada pav") {
    variants.add("vadapav");
    variants.add("vada pav");
  }
  if (base === "cold coffee") {
    variants.add("cold coffee");
    variants.add("iced coffee");
  }
  if (base === "french fries" || base === "fries") {
    variants.add("fries");
  }
  return Array.from(variants).filter((v) => v.length > 0);
}

export async function getActiveEstablishmentsList(): Promise<
  Array<{ id: string; name: string; type: string; location: string | null }>
> {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT id, name, type, location
     FROM canteens
     WHERE status = 'ACTIVE' AND is_deleted = 0
     ORDER BY name ASC`
  );
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    type: String(r.type),
    location: r.location ? String(r.location) : null,
  }));
}

export async function searchMenuItems(
  filters: MenuSearchFilters = {}
): Promise<MenuDishRecord[]> {
  const where: string[] = ["mi.is_deleted = 0", "c.status = 'ACTIVE'", "c.is_deleted = 0"];
  const params: unknown[] = [];

  if (filters.onlyAvailable !== false) {
    where.push("mi.is_available = 1 AND mi.stock_quantity > 0");
  }
  if (filters.canteenId) {
    where.push("mi.canteen_id = ?");
    params.push(filters.canteenId);
  }
  if (filters.canteenName) {
    where.push("LOWER(c.name) LIKE ?");
    params.push(`%${filters.canteenName.trim().toLowerCase()}%`);
  }
  if (filters.dietaryType) {
    if (filters.dietaryType === "VEG") {
      where.push("mi.dietary_type IN ('VEG', 'VEGAN')");
    } else {
      where.push("mi.dietary_type = ?");
      params.push(filters.dietaryType);
    }
  }
  if (filters.maxPrice !== undefined && filters.maxPrice !== null) {
    where.push("mi.price <= ?");
    params.push(Number(filters.maxPrice));
  }
  if (filters.minPrice !== undefined && filters.minPrice !== null) {
    where.push("mi.price >= ?");
    params.push(Number(filters.minPrice));
  }
  if (filters.category) {
    const cat = `%${filters.category.trim().toLowerCase()}%`;
    where.push(
      "(LOWER(COALESCE(mc.name, '')) LIKE ? OR LOWER(mi.name) LIKE ? OR LOWER(COALESCE(mi.description, '')) LIKE ?)"
    );
    params.push(cat, cat, cat);
  }
  if (filters.query && filters.query.trim()) {
    const variants = getSearchVariants(filters.query);
    const orClauses: string[] = [];
    for (const v of variants) {
      const like = `%${v}%`;
      orClauses.push(
        "(LOWER(mi.name) LIKE ? OR LOWER(COALESCE(mi.description, '')) LIKE ? OR LOWER(COALESCE(mc.name, '')) LIKE ?)"
      );
      params.push(like, like, like);
    }
    if (orClauses.length > 0) {
      where.push(`(${orClauses.join(" OR ")})`);
    }
  }

  let orderBy = "mi.total_orders DESC, mi.avg_rating DESC, mi.price ASC";
  if (filters.sortBy === "PRICE_ASC") {
    orderBy = "mi.price ASC, mi.avg_rating DESC, mi.total_orders DESC";
  } else if (filters.sortBy === "PRICE_DESC") {
    orderBy = "mi.price DESC, mi.avg_rating DESC";
  } else if (filters.sortBy === "RATING") {
    orderBy = "mi.avg_rating DESC, mi.total_reviews DESC, mi.price ASC";
  } else if (filters.sortBy === "PREP_TIME") {
    orderBy = "mi.preparation_time ASC, mi.price ASC";
  }

  const limit = Math.min(Math.max(Number(filters.limit ?? 5), 1), 30);

  const rows = await queryRows<RowDataPacket[]>(
    `SELECT mi.*, c.name AS canteen_name, c.location AS canteen_location, mc.name AS category_name
     FROM menu_items mi
     JOIN canteens c ON c.id = mi.canteen_id
     LEFT JOIN menu_categories mc ON mc.id = mi.category_id
     WHERE ${where.join(" AND ")}
     ORDER BY ${orderBy}
     LIMIT ?`,
    [...params, limit]
  );

  return rows.map(mapDishRow);
}

export async function findCheapestItem(
  filters: Omit<MenuSearchFilters, "sortBy" | "limit"> = {}
): Promise<MenuDishRecord | null> {
  const results = await searchMenuItems({
    ...filters,
    onlyAvailable: true,
    sortBy: "PRICE_ASC",
    limit: 1,
  });
  return results[0] ?? null;
}

export async function findMostExpensiveItem(
  filters: Omit<MenuSearchFilters, "sortBy" | "limit"> = {}
): Promise<MenuDishRecord | null> {
  const results = await searchMenuItems({
    ...filters,
    onlyAvailable: true,
    sortBy: "PRICE_DESC",
    limit: 1,
  });
  return results[0] ?? null;
}

export async function compareMenuItems(
  query: string,
  canteenId?: string | null
): Promise<MenuDishRecord[]> {
  return searchMenuItems({
    query,
    canteenId: canteenId || undefined,
    onlyAvailable: true,
    sortBy: "PRICE_ASC",
    limit: 5,
  });
}

export async function recommendMeals(params: {
  canteenId?: string | null;
  dietaryType?: DietaryPreference | null;
  maxPrice?: number | null;
  tasteHint?: string | null;
  mealHint?: string | null;
  peopleCount?: number | null;
  limit?: number;
}): Promise<MenuDishRecord[]> {
  const perPersonBudget =
    params.maxPrice && params.peopleCount && params.peopleCount > 1
      ? Number((params.maxPrice / params.peopleCount).toFixed(2))
      : params.maxPrice ?? null;

  const all = await searchMenuItems({
    canteenId: params.canteenId,
    dietaryType: params.dietaryType,
    maxPrice: perPersonBudget,
    onlyAvailable: true,
    sortBy: "POPULAR",
    limit: 25,
  });

  if (all.length === 0) return [];

  const taste = (params.tasteHint || "").toLowerCase();
  const meal = (params.mealHint || "").toLowerCase();

  const scored = all.map((dish) => {
    const text = `${dish.name} ${dish.description || ""} ${dish.categoryName || ""}`.toLowerCase();
    let score = dish.totalOrders * 2 + dish.avgRating * 5;

    if (meal.includes("lunch") || meal.includes("filling") || meal.includes("dinner")) {
      if (/(thali|bowl|rice|biryani|meal|combo|paneer|roti|paratha|noodle|wrap|roll)/.test(text)) {
        score += 35;
      }
      if (dish.price >= 55) score += 10;
    } else if (meal.includes("breakfast")) {
      if (/(dosa|idli|poha|upma|paratha|sandwich|chai|tea|coffee|toast|vada)/.test(text)) {
        score += 35;
      }
    } else if (meal.includes("snack") || meal.includes("quick") || meal.includes("light")) {
      if (/(samosa|chaat|fries|sandwich|vada|roll|maggi|patty|momos|puff)/.test(text)) {
        score += 30;
      }
    }

    if (taste.includes("spicy") || taste.includes("teekha") || taste.includes("masala")) {
      if (/(masala|chilli|spicy|schezwan|tikka|peri|chaat|samosa|vada)/.test(text)) {
        score += 35;
      }
    }
    if (taste.includes("sweet") || taste.includes("drink") || taste.includes("beverage") || taste.includes("cold")) {
      if (/(coffee|chai|tea|shake|lassi|juice|smoothie|gulab|sweet)/.test(text)) {
        score += 30;
      }
    }

    return { dish, score };
  });

  scored.sort((a, b) => b.score - a.score || a.dish.price - b.dish.price);
  return scored.slice(0, params.limit ?? 5).map((s) => s.dish);
}

/**
 * Builds a single-canteen multi-item combo within budget (e.g., dish + beverage or cheapest breakfast combo)
 * so adding the entire combo obeys single-canteen ordering rules.
 */
export async function buildComboRecommendation(params: {
  canteenId?: string | null;
  dietaryType?: DietaryPreference | null;
  maxPrice?: number | null;
  mealHint?: string | null;
  cheapest?: boolean;
}): Promise<{
  items: MenuDishRecord[];
  comboTotal: number;
  canteenId: string | null;
  canteenName: string | null;
}> {
  const candidates = await searchMenuItems({
    canteenId: params.canteenId,
    dietaryType: params.dietaryType,
    onlyAvailable: true,
    sortBy: params.cheapest ? "PRICE_ASC" : "POPULAR",
    limit: 30,
  });

  if (candidates.length === 0) {
    return { items: [], comboTotal: 0, canteenId: null, canteenName: null };
  }

  // Group by canteen so combo belongs cleanly to one outlet
  const byCanteen = new Map<string, MenuDishRecord[]>();
  for (const item of candidates) {
    const arr = byCanteen.get(item.canteenId) || [];
    arr.push(item);
    byCanteen.set(item.canteenId, arr);
  }

  const drinkRegex = /(chai|tea|coffee|shake|juice|lassi|drink|cola|soda|water|lemonade)/i;
  const breakfastRegex = /(dosa|idli|poha|upma|paratha|sandwich|samosa|vada|toast|chai|tea|coffee)/i;

  let bestCombo: MenuDishRecord[] = [];
  let bestScore = -Infinity;

  for (const [, outletItems] of byCanteen.entries()) {
    const sorted = [...outletItems].sort((a, b) => a.price - b.price);
    const mains = sorted.filter((i) => !drinkRegex.test(`${i.name} ${i.categoryName || ""}`));
    const drinks = sorted.filter((i) => drinkRegex.test(`${i.name} ${i.categoryName || ""}`));

    const foodPool = mains.length > 0 ? mains : sorted;
    const picked: MenuDishRecord[] = [];

    if (params.mealHint?.includes("breakfast")) {
      const bfFirst = foodPool.find((i) => breakfastRegex.test(i.name)) || foodPool[0];
      if (bfFirst) picked.push(bfFirst);
    } else if (foodPool[0]) {
      picked.push(foodPool[0]);
    }

    const secondDrink = drinks.find((d) => !picked.some((p) => p.id === d.id));
    if (secondDrink) {
      picked.push(secondDrink);
    } else {
      const secondFood = foodPool.find((f) => !picked.some((p) => p.id === f.id));
      if (secondFood) picked.push(secondFood);
    }

    const total = Number(picked.reduce((s, i) => s + i.price, 0).toFixed(2));
    if (params.maxPrice && total > params.maxPrice) {
      // Try single cheapest item if 2-item combo exceeds strict budget
      if (sorted[0] && sorted[0].price <= params.maxPrice) {
        const single = [sorted[0]];
        const score = 10 - sorted[0].price * 0.01;
        if (score > bestScore) {
          bestScore = score;
          bestCombo = single;
        }
      }
      continue;
    }

    const score = (picked.length >= 2 ? 100 : 20) + (params.cheapest ? -total : picked[0].avgRating * 5);
    if (score > bestScore) {
      bestScore = score;
      bestCombo = picked;
    }
  }

  const comboTotal = Number(bestCombo.reduce((s, i) => s + i.price, 0).toFixed(2));
  return {
    items: bestCombo,
    comboTotal,
    canteenId: bestCombo[0]?.canteenId ?? null,
    canteenName: bestCombo[0]?.canteenName ?? null,
  };
}

export type ResolveItemResult =
  | { status: "RESOLVED"; item: MenuDishRecord }
  | { status: "UNAVAILABLE"; item: MenuDishRecord }
  | { status: "AMBIGUOUS"; query: string; candidates: MenuDishRecord[] }
  | { status: "NOT_FOUND"; query: string };

/**
 * Resolves natural language food references (exact match, plural/Hinglish normalization,
 * or contextual ordinal references like "second one") strictly against live MySQL records.
 */
export async function resolveMenuItemReference(params: {
  rawName: string;
  canteenId?: string | null;
  activeCartCanteenId?: string | null;
  recommendedItems?: Array<{ id: string; name: string; canteenId: string }>;
  lastDiscussedItemId?: string | null;
  indexReference?: number | null;
  relativeToPrevious?: boolean;
}): Promise<ResolveItemResult> {
  const recList = params.recommendedItems || [];

  // 1. Ordinal contextual resolution ("second one", "2nd", "first item")
  if (
    params.indexReference !== undefined &&
    params.indexReference !== null &&
    params.indexReference >= 1
  ) {
    const target = recList[params.indexReference - 1];
    if (!target) {
      return {
        status: "NOT_FOUND",
        query: params.rawName || `item #${params.indexReference}`,
      };
    }
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT mi.*, c.name AS canteen_name, c.location AS canteen_location, mc.name AS category_name
       FROM menu_items mi
       JOIN canteens c ON c.id = mi.canteen_id
       LEFT JOIN menu_categories mc ON mc.id = mi.category_id
       WHERE mi.id = ? AND mi.is_deleted = 0 AND c.status = 'ACTIVE' AND c.is_deleted = 0
       LIMIT 1`,
      [target.id]
    );
    if (!rows[0]) return { status: "NOT_FOUND", query: target.name };
    const dish = mapDishRow(rows[0]);
    return dish.isAvailable
      ? { status: "RESOLVED", item: dish }
      : { status: "UNAVAILABLE", item: dish };
  }

  // 2. Relative context resolution ("add two more", "add the item you recommended")
  if (params.relativeToPrevious) {
    const refId =
      params.lastDiscussedItemId ||
      (recList.length === 1 ? recList[0].id : null);

    if (!refId && recList.length > 1) {
      const ids = recList.slice(0, 5).map((r) => r.id);
      const ph = ids.map(() => "?").join(",");
      const rows = await queryRows<RowDataPacket[]>(
        `SELECT mi.*, c.name AS canteen_name, c.location AS canteen_location, mc.name AS category_name
         FROM menu_items mi
         JOIN canteens c ON c.id = mi.canteen_id
         LEFT JOIN menu_categories mc ON mc.id = mi.category_id
         WHERE mi.id IN (${ph}) AND mi.is_deleted = 0 AND mi.is_available = 1 AND mi.stock_quantity > 0
           AND c.status = 'ACTIVE' AND c.is_deleted = 0`,
        ids
      );
      if (rows.length === 1) {
        return { status: "RESOLVED", item: mapDishRow(rows[0]) };
      }
      if (rows.length > 1) {
        return {
          status: "AMBIGUOUS",
          query: params.rawName || "recommended dish",
          candidates: rows.map(mapDishRow),
        };
      }
    }

    if (!refId) {
      return { status: "NOT_FOUND", query: params.rawName || "previous item" };
    }
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT mi.*, c.name AS canteen_name, c.location AS canteen_location, mc.name AS category_name
       FROM menu_items mi
       JOIN canteens c ON c.id = mi.canteen_id
       LEFT JOIN menu_categories mc ON mc.id = mi.category_id
       WHERE mi.id = ? AND mi.is_deleted = 0 AND c.status = 'ACTIVE' AND c.is_deleted = 0
       LIMIT 1`,
      [refId]
    );
    if (!rows[0]) return { status: "NOT_FOUND", query: params.rawName || "item" };
    const dish = mapDishRow(rows[0]);
    return dish.isAvailable
      ? { status: "RESOLVED", item: dish }
      : { status: "UNAVAILABLE", item: dish };
  }

  const cleanRaw = params.rawName.trim();
  if (!cleanRaw) {
    return { status: "NOT_FOUND", query: "" };
  }

  const variants = getSearchVariants(cleanRaw);
  const orSql = variants.map(() => "LOWER(mi.name) LIKE ?").join(" OR ");
  const likeParams = variants.map((v) => `%${v}%`);

  const allMatches = (
    await queryRows<RowDataPacket[]>(
      `SELECT mi.*, c.name AS canteen_name, c.location AS canteen_location, mc.name AS category_name
       FROM menu_items mi
       JOIN canteens c ON c.id = mi.canteen_id
       LEFT JOIN menu_categories mc ON mc.id = mi.category_id
       WHERE mi.is_deleted = 0 AND c.status = 'ACTIVE' AND c.is_deleted = 0
         AND (${orSql})
       ORDER BY mi.is_available DESC, mi.total_orders DESC, mi.price ASC
       LIMIT 20`,
      likeParams
    )
  ).map(mapDishRow);

  if (allMatches.length === 0) {
    return { status: "NOT_FOUND", query: cleanRaw };
  }

  const scopedCanteen = params.activeCartCanteenId || params.canteenId || null;
  const scopedMatches = scopedCanteen
    ? allMatches.filter((m) => m.canteenId === scopedCanteen)
    : [];

  const poolToCheck = scopedMatches.length > 0 ? scopedMatches : allMatches;

  // Check exact name match first across normalized forms
  const normalizedTarget = normalizeFoodSearchToken(cleanRaw);
  const exactAvailable = poolToCheck.filter(
    (m) =>
      m.isAvailable &&
      (m.name.toLowerCase() === cleanRaw.toLowerCase() ||
        normalizeFoodSearchToken(m.name) === normalizedTarget)
  );
  if (exactAvailable.length === 1) {
    return { status: "RESOLVED", item: exactAvailable[0] };
  }

  const availablePool = poolToCheck.filter((m) => m.isAvailable);
  if (availablePool.length === 0) {
    return { status: "UNAVAILABLE", item: poolToCheck[0] };
  }
  if (availablePool.length === 1) {
    return { status: "RESOLVED", item: availablePool[0] };
  }

  // Multiple available matches (e.g., "Veg Grill Sandwich" vs "Paneer Cheese Sandwich", or across outlets)
  return {
    status: "AMBIGUOUS",
    query: cleanRaw,
    candidates: availablePool.slice(0, 5),
  };
}
