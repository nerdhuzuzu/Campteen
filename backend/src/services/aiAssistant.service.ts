import crypto from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { execQuery, queryRows } from "../config/db.js";
import {
  CartValidationError,
  executeCartBatch,
  getCustomerCart,
  type CartBatchOperation,
  type CartSummary,
} from "./cart.service.js";
import {
  buildComboRecommendation,
  compareMenuItems,
  findCheapestItem,
  findMostExpensiveItem,
  getActiveEstablishmentsList,
  recommendMeals,
  resolveMenuItemReference,
  searchMenuItems,
  type DietaryPreference,
  type MenuDishRecord,
} from "./menuIntelligence.service.js";

export const NluIntentEnum = z.enum([
  "MENU_SEARCH",
  "CHEAPEST_ITEM",
  "PRICE_FILTER",
  "FOOD_RECOMMENDATION",
  "DIETARY_FILTER",
  "ITEM_AVAILABILITY",
  "ADD_TO_CART",
  "ADD_MULTIPLE_ITEMS",
  "REMOVE_FROM_CART",
  "UPDATE_QUANTITY",
  "VIEW_CART",
  "CART_TOTAL",
  "CLEAR_CART",
  "COMBO_RECOMMENDATION",
  "ORDER_STATUS",
  "GENERAL_HELP",
]);

export type NluIntent = z.infer<typeof NluIntentEnum>;

export const NluItemEntitySchema = z.object({
  itemName: z.string().default(""),
  quantity: z.coerce.number().int().min(1).max(30).default(1),
  quantityMode: z.enum(["ADD", "SET"]).default("ADD"),
  indexReference: z.coerce.number().int().min(1).max(20).nullable().optional(),
  relativeToPrevious: z.boolean().optional().default(false),
});

export const NluPlanSchema = z.object({
  intent: NluIntentEnum,
  items: z.array(NluItemEntitySchema).default([]),
  isComboAdd: z.boolean().optional().default(false),
  searchQuery: z.string().nullable().optional(),
  dietaryType: z.enum(["VEG", "NON_VEG", "VEGAN", "EGG"]).nullable().optional(),
  maxPrice: z.coerce.number().positive().nullable().optional(),
  minPrice: z.coerce.number().nonnegative().nullable().optional(),
  sortBy: z
    .enum(["PRICE_ASC", "PRICE_DESC", "POPULAR", "RATING", "PREP_TIME"])
    .nullable()
    .optional(),
  canteenName: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  mealHint: z.string().nullable().optional(),
  tasteHint: z.string().nullable().optional(),
  peopleCount: z.coerce.number().int().min(1).max(20).nullable().optional(),
  isCompare: z.boolean().optional().default(false),
  limit: z.coerce.number().int().min(1).max(20).nullable().optional(),
});

export type NluPlan = z.infer<typeof NluPlanSchema>;

export interface StoredRecommendationRef {
  index: number;
  id: string;
  name: string;
  canteenId: string;
  canteenName: string;
  price: number;
}

export interface ChatTurnRecord {
  id: string;
  role: "user" | "assistant";
  text: string;
  intent?: NluIntent;
  items?: MenuDishRecord[];
  clarificationOptions?: MenuDishRecord[];
  cartUpdated?: boolean;
  errorCode?: string | null;
  followUpSuggestions?: string[];
  createdAt: string;
}

export interface AiAssistantReply {
  sessionKey: string;
  intent: NluIntent;
  response: string;
  items: MenuDishRecord[];
  clarificationOptions: MenuDishRecord[];
  cartUpdated: boolean;
  cart: CartSummary;
  errorCode: string | null;
  followUpSuggestions: string[];
  messages: ChatTurnRecord[];
}

const NUMBER_WORD_MAP: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  ek: 1,
  single: 1,
  two: 2,
  do: 2,
  couple: 2,
  three: 3,
  teen: 3,
  four: 4,
  char: 4,
  chaar: 4,
  five: 5,
  paanch: 5,
  panch: 5,
  six: 6,
  cheh: 6,
  seven: 7,
  saat: 7,
  eight: 8,
  aath: 8,
  nine: 9,
  nau: 9,
  ten: 10,
  das: 10,
};

const ORDINAL_MAP: Array<[RegExp, number]> = [
  [/\b(1st|first|pehla|pehle|1st one|first one)\b/i, 1],
  [/\b(2nd|second|doosra|dusra|2nd one|second one)\b/i, 2],
  [/\b(3rd|third|teesra|tisra|3rd one|third one)\b/i, 3],
  [/\b(4th|fourth|chautha|4th one|fourth one)\b/i, 4],
  [/\b(5th|fifth|panchwa|5th one|fifth one)\b/i, 5],
];

function parseQuantityWordOrNum(token: string | undefined): number | null {
  if (!token) return null;
  const clean = token.trim().toLowerCase();
  if (/^\d+$/.test(clean)) return Number(clean);
  if (NUMBER_WORD_MAP[clean] !== undefined) return NUMBER_WORD_MAP[clean];
  return null;
}

function extractMaxPrice(text: string): number | null {
  const patterns = [
    /(?:under|below|less than|within|max|upto|up to|ke andar|se kam|budget(?: of| is)?|have|sirf|only)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)/i,
    /(?:₹|rs\.?|inr)\s*(\d+(?:\.\d+)?)\s*(?:ke andar|se kam|mein|me|budget|or less|tak)?/i,
    /(\d+(?:\.\d+)?)\s*(?:rupees?|rupay|rs\.?|inr)\s*(?:ke andar|se kam|mein|me|budget|tak)?/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > 0) return val;
    }
  }
  return null;
}

function extractDietaryType(text: string): DietaryPreference | null {
  if (/\b(non[\s-]?veg|chicken|mutton|fish|meat|non vegetarian)\b/i.test(text)) {
    return "NON_VEG";
  }
  if (/\b(vegan|plant[\s-]?based)\b/i.test(text)) {
    return "VEGAN";
  }
  if (/\b(egg|eggetarian|omelette|anda)\b/i.test(text)) {
    return "EGG";
  }
  if (/\b(veg|vegetarian|shakahari|pure veg)\b/i.test(text)) {
    return "VEG";
  }
  return null;
}

function extractOrdinalReference(text: string): number | null {
  for (const [re, idx] of ORDINAL_MAP) {
    if (re.test(text)) return idx;
  }
  const hashNum = text.match(/\b(?:item|option|dish|number|#)\s*(\d+)\b/i);
  if (hashNum && hashNum[1]) {
    const idx = Number(hashNum[1]);
    if (idx >= 1 && idx <= 20) return idx;
  }
  return null;
}

function parseItemListSegment(segmentText: string): Array<{
  itemName: string;
  quantity: number;
}> {
  // Clean leading/trailing filler phrases
  let cleaned = segmentText
    .replace(
      /^(?:please\s+)?(?:can you\s+)?(?:add|order|put|daal|dal|dalo|give me|get me|i want|want to order|pack|take)\s+/i,
      ""
    )
    .replace(/\b(to|in|into)\s+(my\s+)?(cart|tray|basket|bag)\s*$/i, "")
    .replace(/\b(in\s+cart|kar\s+do|karo|bhai|please|pls|plz)\s*$/i, "")
    .trim();

  if (!cleaned) return [];

  // Split by comma, "and", "aur", "&", "+"
  const parts = cleaned
    .split(/\s*(?:,|\+|&|\band\b|\baur\b)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);

  const parsed: Array<{ itemName: string; quantity: number }> = [];
  for (const part of parts) {
    let chunk = part
      .replace(/\b(from|at)\s+(?:my\s+)?(?:cart|tray|menu)\b/i, "")
      .trim();
    if (!chunk) continue;

    // Match leading number or word ("2 samosas", "two cold coffees", "a sandwich")
    const leadingMatch = chunk.match(
      /^(\d+|a|an|one|ek|two|do|three|teen|four|char|chaar|five|paanch|panch|six|seven|eight|nine|ten)\s+(.+)$/i
    );
    if (leadingMatch) {
      const qty = parseQuantityWordOrNum(leadingMatch[1]) ?? 1;
      const itemName = leadingMatch[2]
        .replace(/^(?:plates?|cups?|glasses?|pieces?|pcs?|nos?)\s+(?:of\s+)?/i, "")
        .trim();
      if (itemName) {
        parsed.push({ itemName, quantity: Math.min(Math.max(qty, 1), 30) });
      }
      continue;
    }

    parsed.push({ itemName: chunk, quantity: 1 });
  }

  return parsed;
}

/**
 * Fast, reliable Hinglish + English deterministic NLU parser.
 * Used both as zero-latency fallback when Gemini is offline/rate-limited/unavailable
 * and during deterministic test execution.
 */
export function parseNaturalLanguageDeterministic(message: string): NluPlan {
  const text = message.trim();
  const lower = text.toLowerCase();
  const dietaryType = extractDietaryType(text);
  const maxPrice = extractMaxPrice(text);
  const ordinalIdx = extractOrdinalReference(text);

  // 1. CLEAR_CART
  if (
    /\b(clear|empty|khali|reset|remove all|delete all|empty out)\b.*\b(cart|tray|basket|bag)\b/i.test(
      lower
    ) ||
    /^(clear cart|empty cart|clear tray|empty tray)$/i.test(lower)
  ) {
    return {
      intent: "CLEAR_CART",
      items: [],
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 2. CART_TOTAL vs VIEW_CART
  if (
    (/\b(cart|tray|basket|bag)\b/i.test(lower) &&
      /\b(total|bill|amount|how much|kitna|payable|tax|gst|subtotal|cost)\b/i.test(lower)) ||
    /^(kitna bill hua|cart total|bill total)$/i.test(lower)
  ) {
    return {
      intent: "CART_TOTAL",
      items: [],
      isComboAdd: false,
      isCompare: false,
    };
  }

  if (
    (/\b(what'?s in|whats in|show|view|check|see|list|dekho|kya hai|dikhao)\b/i.test(
      lower
    ) &&
      /\b(cart|tray|basket|bag)\b/i.test(lower)) ||
    /^(my cart|cart|tray|view cart|show cart)$/i.test(lower)
  ) {
    return {
      intent: "VIEW_CART",
      items: [],
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 3. REMOVE_FROM_CART
  if (
    /^(remove|delete|drop|hatao|nikaal|nikal)\b/i.test(lower) ||
    /\b(remove|hatao|nikal)\b.+\b(from cart|from tray|cart se)\b/i.test(lower)
  ) {
    const targetRaw = text
      .replace(/^(please\s+)?(remove|delete|drop|hatao|nikaal|nikal)\s+/i, "")
      .replace(/\s+(from|in)\s+(my\s+)?(cart|tray|basket|bag).*$/i, "")
      .replace(/^(the|a|an)\s+/i, "")
      .trim();

    return {
      intent: "REMOVE_FROM_CART",
      items: targetRaw
        ? [{ itemName: targetRaw, quantity: 1, quantityMode: "SET", relativeToPrevious: false }]
        : [],
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 4. UPDATE_QUANTITY ("increase samosa quantity to 4", "set tea to 3", "change tea qty to 2")
  const updateSetMatch = text.match(
    /\b(?:increase|decrease|change|update|set|make|karo)\s+(?:the\s+)?(?:quantity\s+of\s+)?(.+?)\s+(?:quantity|qty)?\s*(?:to|as|=)\s*(\d+|one|ek|two|do|three|teen|four|char|five|paanch|six|seven|eight|nine|ten)\b/i
  );
  if (updateSetMatch) {
    const itemName = updateSetMatch[1]
      .replace(/\b(quantity|qty|count)\b/gi, "")
      .replace(/^(the|a|an)\s+/i, "")
      .trim();
    const qty = parseQuantityWordOrNum(updateSetMatch[2]) ?? 1;
    return {
      intent: "UPDATE_QUANTITY",
      items: [{ itemName, quantity: qty, quantityMode: "SET", relativeToPrevious: false }],
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 5. Contextual combo add ("add one of everything from this combo")
  if (
    /\b(add|order)\b/i.test(lower) &&
    /\b(everything|all items|both|all of them|this combo|that combo|whole combo)\b/i.test(
      lower
    )
  ) {
    return {
      intent: "ADD_MULTIPLE_ITEMS",
      items: [],
      isComboAdd: true,
      isCompare: false,
    };
  }

  // 6. Contextual ordinal / relative add ("add the second one", "add two more of the item you recommended")
  if (
    /\b(add|order|plus|more|ek aur|aur)\b/i.test(lower) &&
    (ordinalIdx !== null ||
      /\b(you recommended|recommended item|previous item|that item|same item|two more|one more|\d+\s+more)\b/i.test(
        lower
      ))
  ) {
    const qtyMatch = lower.match(
      /\b(\d+|one|ek|two|do|three|teen|four|char|five|paanch)\s+(?:more|extra)\b/i
    );
    const qty = qtyMatch ? parseQuantityWordOrNum(qtyMatch[1]) ?? 1 : 1;
    return {
      intent: "ADD_TO_CART",
      items: [
        {
          itemName: "",
          quantity: qty,
          quantityMode: "ADD",
          indexReference: ordinalIdx,
          relativeToPrevious: ordinalIdx === null,
        },
      ],
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 7. Direct ADD_TO_CART / ADD_MULTIPLE_ITEMS
  const isRecommendationLikeGiveMe =
    /\b(give me|suggest|recommend)\b/i.test(lower) &&
    /\b(combo|combination|meal|lunch|breakfast|dinner|snack|something|under|below|cheapest|best)\b/i.test(
      lower
    );

  if (
    !isRecommendationLikeGiveMe &&
    (/^(?:please\s+)?(?:can you\s+)?(?:add|order|put|daal|dal|pack|get me|i want|i'd like|give me)\b/i.test(
      lower
    ) ||
      /\b(?:add|daal do|dal do)\b/i.test(lower))
  ) {
    const extractedItems = parseItemListSegment(text);
    if (extractedItems.length > 0) {
      return {
        intent: extractedItems.length > 1 ? "ADD_MULTIPLE_ITEMS" : "ADD_TO_CART",
        items: extractedItems.map((it) => ({
          itemName: it.itemName,
          quantity: it.quantity,
          quantityMode: "ADD" as const,
          relativeToPrevious: false,
        })),
        isComboAdd: false,
        isCompare: false,
      };
    }
  }

  // 8. ORDER_STATUS
  if (
    /\b(order status|my order|where is my order|where is my|track|token|mera order|recent order|previous order|past order|last order|kaha pahucha)\b/i.test(
      lower
    )
  ) {
    return {
      intent: "ORDER_STATUS",
      items: [],
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 9. CHEAPEST_ITEM / MOST EXPENSIVE
  if (
    /\b(cheapest|lowest price|least expensive|most affordable|sabse sasta|sasta wala|sasti)\b/i.test(
      lower
    ) &&
    !/\b(combo|combination)\b/i.test(lower)
  ) {
    return {
      intent: "CHEAPEST_ITEM",
      items: [],
      dietaryType,
      maxPrice,
      sortBy: "PRICE_ASC",
      limit: 1,
      isComboAdd: false,
      isCompare: false,
    };
  }

  if (/\b(most expensive|costliest|highest price|sabse mehenga|mehenga)\b/i.test(lower)) {
    return {
      intent: "MENU_SEARCH",
      items: [],
      dietaryType,
      sortBy: "PRICE_DESC",
      limit: 1,
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 10. COMBO_RECOMMENDATION
  if (/\b(combo|combination|meal deal|pairing)\b/i.test(lower)) {
    const mealHint = /\bbreakfast\b/i.test(lower)
      ? "breakfast"
      : /\blunch\b/i.test(lower)
        ? "lunch"
        : /\bsnack\b/i.test(lower)
          ? "snack"
          : null;
    return {
      intent: "COMBO_RECOMMENDATION",
      items: [],
      dietaryType,
      maxPrice,
      mealHint,
      sortBy: /\b(cheapest|sasta|affordable)\b/i.test(lower) ? "PRICE_ASC" : "POPULAR",
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 11. ITEM_AVAILABILITY
  const availMatch = text.match(
    /\b(?:is|are|kya|do you have)\s+(.+?)\s+(?:available|in stock|milega|hai|present)\b/i
  );
  if (availMatch && availMatch[1]) {
    return {
      intent: "ITEM_AVAILABILITY",
      items: [],
      searchQuery: availMatch[1].replace(/^(any|some|the|a|an)\s+/i, "").trim(),
      dietaryType,
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 12. COMPARE PRICES
  if (/\b(compare|cheaper where|which canteen|sasta kahan)\b/i.test(lower)) {
    const q = text
      .replace(/\b(compare|prices?|for|between|canteens?|outlets?|which|canteen|has|cheaper)\b/gi, "")
      .trim();
    return {
      intent: "MENU_SEARCH",
      items: [],
      searchQuery: q || null,
      sortBy: "PRICE_ASC",
      isCompare: true,
      limit: 5,
      isComboAdd: false,
    };
  }

  // 13. FOOD_RECOMMENDATION
  const peopleMatch = lower.match(/\bfor\s+(\d+|two|do|three|teen|four|char)\s+(?:people|persons|students|log|friends)\b/i);
  const peopleCount = peopleMatch ? parseQuantityWordOrNum(peopleMatch[1]) : null;
  const mealHint = /\b(lunch|filling)\b/i.test(lower)
    ? "filling lunch"
    : /\bbreakfast\b/i.test(lower)
      ? "breakfast"
      : /\b(snack|light|break)\b/i.test(lower)
        ? "snack"
        : /\bdinner\b/i.test(lower)
          ? "dinner"
          : null;
  const tasteHint = /\b(spicy|teekha|masala|hot|chatpata)\b/i.test(lower)
    ? "spicy"
    : /\b(sweet|cold|refreshing|drink)\b/i.test(lower)
      ? "sweet"
      : null;

  if (
    /\b(suggest|recommend|batao|what should i eat|craving|hungry|bhukh|meal|filling lunch|spicy|for two people)\b/i.test(
      lower
    )
  ) {
    return {
      intent: "FOOD_RECOMMENDATION",
      items: [],
      dietaryType,
      maxPrice,
      mealHint,
      tasteHint,
      peopleCount,
      limit: 5,
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 14. PRICE_FILTER
  if (maxPrice !== null) {
    return {
      intent: "PRICE_FILTER",
      items: [],
      dietaryType,
      maxPrice,
      sortBy: "PRICE_ASC",
      limit: /\b(all|more|sab)\b/i.test(lower) ? 15 : 5,
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 15. DIETARY_FILTER
  if (dietaryType && !/\b(cheapest|under|below)\b/i.test(lower)) {
    return {
      intent: "DIETARY_FILTER",
      items: [],
      dietaryType,
      limit: /\b(all|more|sab)\b/i.test(lower) ? 15 : 5,
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 16. GENERAL_HELP
  if (
    /^(hi|hello|hey|namaste|help|what can you do|menu help|start|\?)$/i.test(lower) ||
    /\b(help me|how does this work|commands)\b/i.test(lower)
  ) {
    return {
      intent: "GENERAL_HELP",
      items: [],
      isComboAdd: false,
      isCompare: false,
    };
  }

  // 17. MENU_SEARCH fallback
  const searchClean = text
    .replace(/\b(show|search|find|dikhao|do you have|menu|items|dishes|food|available|all|top|more|please)\b/gi, "")
    .trim();

  return {
    intent: "MENU_SEARCH",
    items: [],
    searchQuery: searchClean.length >= 2 ? searchClean : null,
    dietaryType,
    maxPrice,
    limit: /\b(all|more)\b/i.test(lower) ? 15 : 5,
    isComboAdd: false,
    isCompare: false,
  };
}

/**
 * Calls Gemini REST API with strict JSON schema output when GEMINI_API_KEY is configured
 * outside test environments, falling back seamlessly to deterministic Hinglish/English NLU on error/timeout.
 */
async function extractPlanWithOptionalGemini(params: {
  message: string;
  selectedCanteenName: string | null;
  cartSummary: CartSummary;
  recommendedRefs: StoredRecommendationRef[];
}): Promise<NluPlan> {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const isTest = process.env.NODE_ENV === "test";

  // Keep deterministic NLU authoritative in automated tests or when GEMINI_API_KEY is absent
  if (!apiKey || isTest) {
    return parseNaturalLanguageDeterministic(params.message);
  }

  const deterministicHint = parseNaturalLanguageDeterministic(params.message);
  const model = (process.env.LLM_MODEL || "gemini-2.5-flash").trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemInstruction = [
    "You are the NLU router for Campteen, a campus canteen ordering platform.",
    "Classify the user's message (English or Hinglish) into EXACTLY ONE intent and extract structured entities.",
    "NEVER invent menu item IDs, prices, or order facts.",
    "Intents: MENU_SEARCH, CHEAPEST_ITEM, PRICE_FILTER, FOOD_RECOMMENDATION, DIETARY_FILTER, ITEM_AVAILABILITY, ADD_TO_CART, ADD_MULTIPLE_ITEMS, REMOVE_FROM_CART, UPDATE_QUANTITY, VIEW_CART, CART_TOTAL, CLEAR_CART, COMBO_RECOMMENDATION, ORDER_STATUS, GENERAL_HELP.",
    `Selected canteen: ${params.selectedCanteenName || "None"}`,
    `Current cart (${params.cartSummary.canteenName || "Empty"}): ${
      params.cartSummary.items.map((i) => `${i.quantity}x ${i.name}`).join(", ") || "empty"
    }`,
    `Previously recommended items: ${
      params.recommendedRefs.map((r) => `${r.index}. ${r.name} (₹${r.price})`).join("; ") || "none"
    }`,
  ].join("\n");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5500);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: "user", parts: [{ text: params.message }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!res.ok) {
      return deterministicHint;
    }

    const payload = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const rawJsonText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJsonText) return deterministicHint;

    const parsedJson = JSON.parse(rawJsonText);
    const validated = NluPlanSchema.safeParse(parsedJson);
    if (!validated.success) {
      return deterministicHint;
    }
    return validated.data;
  } catch {
    return deterministicHint;
  } finally {
    clearTimeout(timeout);
  }
}

interface AiSessionState {
  id: string;
  selectedCanteenId: string | null;
  preferredDiet: DietaryPreference | null;
  lastBudget: number | null;
  recommendedItems: StoredRecommendationRef[];
  lastDiscussedItemId: string | null;
  messages: ChatTurnRecord[];
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (!raw) return fallback;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

export async function getOrLoadAiSession(
  userId: string,
  sessionKey = "default"
): Promise<AiSessionState> {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT * FROM ai_conversation_sessions
     WHERE user_id = ? AND session_key = ? LIMIT 1`,
    [userId, sessionKey]
  );

  if (rows[0]) {
    const r = rows[0];
    return {
      id: String(r.id),
      selectedCanteenId: r.selected_canteen_id ? String(r.selected_canteen_id) : null,
      preferredDiet: (r.preferred_diet as DietaryPreference | null) ?? null,
      lastBudget: r.last_budget !== null ? Number(r.last_budget) : null,
      recommendedItems: safeParseJson<StoredRecommendationRef[]>(
        r.recommended_item_ids,
        []
      ),
      lastDiscussedItemId: r.last_discussed_item_id
        ? String(r.last_discussed_item_id)
        : null,
      messages: safeParseJson<ChatTurnRecord[]>(r.messages_json, []),
    };
  }

  const newId = crypto.randomUUID();
  await execQuery(
    `INSERT INTO ai_conversation_sessions (id, user_id, session_key, recommended_item_ids, messages_json)
     VALUES (?, ?, ?, '[]', '[]')`,
    [newId, userId, sessionKey]
  );

  return {
    id: newId,
    selectedCanteenId: null,
    preferredDiet: null,
    lastBudget: null,
    recommendedItems: [],
    lastDiscussedItemId: null,
    messages: [],
  };
}

async function saveAiSession(
  session: AiSessionState
): Promise<void> {
  const trimmedMessages = session.messages.slice(-24);
  await execQuery(
    `UPDATE ai_conversation_sessions
     SET selected_canteen_id = ?,
         preferred_diet = ?,
         last_budget = ?,
         recommended_item_ids = ?,
         last_discussed_item_id = ?,
         messages_json = ?
     WHERE id = ?`,
    [
      session.selectedCanteenId,
      session.preferredDiet,
      session.lastBudget,
      JSON.stringify(session.recommendedItems),
      session.lastDiscussedItemId,
      JSON.stringify(trimmedMessages),
      session.id,
    ]
  );
}

function formatDishLine(d: MenuDishRecord, showOutlet: boolean): string {
  const outletPart = showOutlet ? ` at ${d.canteenName}` : "";
  return `• ${d.name}${outletPart} — ₹${d.price} (${d.dietaryType}, ~${d.preparationTime} min)`;
}

function toRecRefs(dishes: MenuDishRecord[]): StoredRecommendationRef[] {
  return dishes.map((d, idx) => ({
    index: idx + 1,
    id: d.id,
    name: d.name,
    canteenId: d.canteenId,
    canteenName: d.canteenName,
    price: d.price,
  }));
}

/**
 * Main AI Canteen Assistant orchestration pipeline:
 * 1. Loads customer session memory, preferences, and current server cart.
 * 2. Extracts validated intent + entities (Gemini structured output with deterministic Hinglish fallback).
 * 3. Queries live MySQL menu intelligence and executes atomic Cart Service operations when requested.
 * 4. Persists updated conversational context and returns synchronized cart & rich UI payload.
 */
export async function processAiAssistantMessage(params: {
  userId: string;
  message: string;
  selectedCanteenId?: string | null;
  sessionKey?: string;
  idempotencyKey?: string | null;
}): Promise<AiAssistantReply> {
  const sessionKey = (params.sessionKey || "default").trim().slice(0, 100);
  const cleanMessage = params.message.trim();
  const session = await getOrLoadAiSession(params.userId, sessionKey);

  if (params.selectedCanteenId !== undefined) {
    session.selectedCanteenId = params.selectedCanteenId || null;
  }

  let currentCart = await getCustomerCart(params.userId);
  const outlets = await getActiveEstablishmentsList();

  const effectiveCanteenId = session.selectedCanteenId || null;
  const selectedOutletObj = effectiveCanteenId
    ? outlets.find((o) => o.id === effectiveCanteenId) || null
    : null;

  const plan = await extractPlanWithOptionalGemini({
    message: cleanMessage,
    selectedCanteenName: selectedOutletObj?.name || null,
    cartSummary: currentCart,
    recommendedRefs: session.recommendedItems,
  });

  // Resolve explicit canteen name mentioned inside message (if any)
  let queryCanteenId = effectiveCanteenId;
  if (plan.canteenName) {
    const matchedOutlet = outlets.find((o) =>
      o.name.toLowerCase().includes(plan.canteenName!.toLowerCase())
    );
    if (matchedOutlet) {
      queryCanteenId = matchedOutlet.id;
    }
  }

  // Load saved customer dietary preference as soft hint ONLY when appropriate
  let savedCustomerDiet: DietaryPreference | null = null;
  if (!plan.dietaryType) {
    const [prefRow] = await queryRows<RowDataPacket[]>(
      "SELECT dietary_type FROM customer_preferences WHERE user_id = ? LIMIT 1",
      [params.userId]
    );
    if (prefRow?.dietary_type) {
      savedCustomerDiet = String(prefRow.dietary_type) as DietaryPreference;
    }
  }

  let responseText = "";
  let resultItems: MenuDishRecord[] = [];
  let clarificationOptions: MenuDishRecord[] = [];
  let cartUpdated = false;
  let errorCode: string | null = null;
  let followUps: string[] = [];

  if (plan.dietaryType) session.preferredDiet = plan.dietaryType;
  if (plan.maxPrice) session.lastBudget = plan.maxPrice;

  switch (plan.intent) {
    case "CHEAPEST_ITEM": {
      const cheapest = await findCheapestItem({
        canteenId: queryCanteenId,
        dietaryType: plan.dietaryType || undefined,
        maxPrice: plan.maxPrice || undefined,
        category: plan.category || undefined,
      });

      if (!cheapest) {
        errorCode = "EMPTY_MENU";
        responseText = selectedOutletObj
          ? `No available${plan.dietaryType ? ` ${plan.dietaryType}` : ""} dishes found at ${selectedOutletObj.name} right now.`
          : `No available${plan.dietaryType ? ` ${plan.dietaryType}` : ""} dishes found across active outlets right now.`;
        followUps = ["Show all outlets", "What's in my cart?"];
      } else {
        resultItems = [cheapest];
        session.recommendedItems = toRecRefs(resultItems);
        session.lastDiscussedItemId = cheapest.id;
        responseText = `The cheapest available${plan.dietaryType ? ` ${plan.dietaryType}` : ""} item${
          selectedOutletObj ? ` at ${selectedOutletObj.name}` : ""
        } is ${cheapest.name} (${cheapest.canteenName}) for ₹${cheapest.price}.`;
        followUps = [`Add ${cheapest.name}`, "Show items under ₹50", "What's in my cart?"];
      }
      break;
    }

    case "PRICE_FILTER":
    case "DIETARY_FILTER":
    case "MENU_SEARCH": {
      if (plan.sortBy === "PRICE_DESC" && plan.limit === 1) {
        const priciest = await findMostExpensiveItem({
          canteenId: queryCanteenId,
          dietaryType: plan.dietaryType || undefined,
        });
        if (!priciest) {
          errorCode = "EMPTY_MENU";
          responseText = "No matching available dishes found right now.";
        } else {
          resultItems = [priciest];
          session.recommendedItems = toRecRefs(resultItems);
          session.lastDiscussedItemId = priciest.id;
          responseText = `The highest-priced available dish is ${priciest.name} at ${priciest.canteenName} for ₹${priciest.price}.`;
          followUps = [`Add ${priciest.name}`, "What's the cheapest item?"];
        }
        break;
      }

      if (plan.isCompare && plan.searchQuery) {
        const compared = await compareMenuItems(plan.searchQuery, null);
        if (compared.length === 0) {
          errorCode = "ITEM_NOT_FOUND";
          responseText = `I couldn't find "${plan.searchQuery}" across any active campus outlet.`;
        } else {
          resultItems = compared.slice(0, 5);
          session.recommendedItems = toRecRefs(resultItems);
          session.lastDiscussedItemId = resultItems.length === 1 ? resultItems[0].id : null;
          responseText =
            `Price comparison for "${plan.searchQuery}":\n` +
            resultItems.map((i) => formatDishLine(i, true)).join("\n");
          followUps = ["Add the first one", "What's the cheapest item?"];
        }
        break;
      }

      const maxLimit = plan.limit ?? 5;
      const found = await searchMenuItems({
        query: plan.searchQuery || undefined,
        canteenId: queryCanteenId,
        dietaryType: plan.dietaryType || undefined,
        maxPrice: plan.maxPrice || undefined,
        minPrice: plan.minPrice || undefined,
        category: plan.category || undefined,
        sortBy: plan.sortBy || (plan.maxPrice ? "PRICE_ASC" : "POPULAR"),
        limit: maxLimit,
      });

      if (found.length === 0) {
        errorCode = "ITEM_NOT_FOUND";
        const qualifier = [
          plan.dietaryType || "",
          plan.maxPrice ? `under ₹${plan.maxPrice}` : "",
          plan.searchQuery ? `matching "${plan.searchQuery}"` : "",
        ]
          .filter(Boolean)
          .join(" ");
        responseText = `No available dishes found ${qualifier}${
          selectedOutletObj ? ` at ${selectedOutletObj.name}` : ""
        }.`;
        followUps = ["Show top available dishes", "What's the cheapest item?"];
      } else {
        resultItems = found.slice(0, maxLimit);
        session.recommendedItems = toRecRefs(resultItems);
        session.lastDiscussedItemId = resultItems.length === 1 ? resultItems[0].id : null;
        const header = plan.maxPrice
          ? `Available${plan.dietaryType ? ` ${plan.dietaryType}` : ""} dishes under ₹${plan.maxPrice}:`
          : plan.dietaryType
            ? `Available ${plan.dietaryType} dishes:`
            : plan.searchQuery
              ? `Matching dishes for "${plan.searchQuery}":`
              : "Popular available dishes:";
        responseText =
          `${header}\n` +
          resultItems.map((i) => formatDishLine(i, !selectedOutletObj)).join("\n");
        followUps =
          resultItems.length >= 2
            ? ["Add the first one", "Add the second one", "What's in my cart?"]
            : [`Add ${resultItems[0].name}`, "What's in my cart?"];
      }
      break;
    }

    case "FOOD_RECOMMENDATION": {
      const effectiveDiet =
        plan.dietaryType ||
        session.preferredDiet ||
        (savedCustomerDiet && savedCustomerDiet !== "VEG" ? null : savedCustomerDiet);

      const recs = await recommendMeals({
        canteenId: queryCanteenId,
        dietaryType: plan.dietaryType || (plan.mealHint ? null : effectiveDiet),
        maxPrice: plan.maxPrice || undefined,
        tasteHint: plan.tasteHint || undefined,
        mealHint: plan.mealHint || undefined,
        peopleCount: plan.peopleCount || undefined,
        limit: plan.limit ?? 5,
      });

      if (recs.length === 0) {
        errorCode = "EMPTY_MENU";
        responseText = `I couldn't find available dishes matching your preferences${
          plan.maxPrice ? ` under ₹${plan.maxPrice}` : ""
        }.`;
        followUps = ["Show all available dishes", "What's the cheapest item?"];
      } else {
        resultItems = recs;
        session.recommendedItems = toRecRefs(resultItems);
        session.lastDiscussedItemId = resultItems.length === 1 ? resultItems[0].id : null;
        const note =
          plan.peopleCount && plan.peopleCount > 1
            ? `Recommended dishes for ${plan.peopleCount} people${
                plan.maxPrice ? ` (total budget ₹${plan.maxPrice})` : ""
              }:`
            : plan.maxPrice
              ? `Top meal picks under ₹${plan.maxPrice}:`
              : "Recommended from today's live menu:";
        responseText =
          `${note}\n` +
          resultItems.map((i) => formatDishLine(i, !selectedOutletObj)).join("\n");
        followUps =
          resultItems.length >= 2
            ? ["Add the first one", "Add the second one", "Give me a combo"]
            : [`Add ${resultItems[0].name}`, "What's in my cart?"];
      }
      break;
    }

    case "COMBO_RECOMMENDATION": {
      const combo = await buildComboRecommendation({
        canteenId: queryCanteenId,
        dietaryType: plan.dietaryType || undefined,
        maxPrice: plan.maxPrice || undefined,
        mealHint: plan.mealHint || undefined,
        cheapest: plan.sortBy === "PRICE_ASC",
      });
      if (combo.items.length === 0) {
        errorCode = "EMPTY_MENU";
        responseText = `No available combo fits right now${
          plan.maxPrice ? ` under ₹${plan.maxPrice}` : ""
        }.`;
      } else {
        resultItems = combo.items;
        session.recommendedItems = toRecRefs(resultItems);
        session.lastDiscussedItemId = null;
        responseText =
          `Suggested combo from ${combo.canteenName} (Combo total ₹${combo.comboTotal}):\n` +
          combo.items.map((i) => formatDishLine(i, false)).join("\n");
        followUps = ["Add one of everything from this combo", "What's in my cart?"];
      }
      break;
    }

    case "ITEM_AVAILABILITY": {
      const query = plan.searchQuery || plan.items[0]?.itemName || "";
      const matches = await searchMenuItems({
        query,
        canteenId: queryCanteenId,
        onlyAvailable: false,
        limit: 5,
      });
      if (matches.length === 0) {
        errorCode = "ITEM_NOT_FOUND";
        responseText = `I couldn't find "${query}" on any active outlet menu.`;
      } else {
        resultItems = matches;
        const available = matches.filter((m) => m.isAvailable);
        const unavailable = matches.filter((m) => !m.isAvailable);
        if (available.length > 0) {
          session.recommendedItems = toRecRefs(available);
          session.lastDiscussedItemId = available.length === 1 ? available[0].id : null;
          responseText =
            `Available right now:\n` +
            available
              .map(
                (i) =>
                  `• ${i.name} at ${i.canteenName} — ₹${i.price} (${i.stockQuantity} in stock)`
              )
              .join("\n");
          followUps = [`Add ${available[0].name}`];
        } else {
          errorCode = "ITEM_UNAVAILABLE";
          responseText = `"${unavailable[0].name}" at ${unavailable[0].canteenName} is currently sold out or unavailable.`;
          followUps = ["What's the cheapest item?", "Suggest something available"];
        }
      }
      break;
    }

    case "ADD_TO_CART":
    case "ADD_MULTIPLE_ITEMS": {
      let entityTargets = [...plan.items];
      if (plan.isComboAdd) {
        if (session.recommendedItems.length === 0) {
          errorCode = "NO_CONTEXT_COMBO";
          responseText =
            "I don't have an active combo or dish list yet. Ask me for a combo or meal recommendation first!";
          followUps = ["Give me the cheapest breakfast combo", "Suggest a meal under ₹100"];
          break;
        }
        entityTargets = session.recommendedItems.map((r) => ({
          itemName: r.name,
          quantity: 1,
          quantityMode: "ADD" as const,
          indexReference: r.index,
          relativeToPrevious: false,
        }));
      }

      if (entityTargets.length === 0) {
        errorCode = "INVALID_OPERATION";
        responseText = "Please specify which dish name and quantity you want me to add.";
        break;
      }

      const resolvedOps: CartBatchOperation[] = [];
      const resolvedDishes: MenuDishRecord[] = [];
      const errors: string[] = [];

      for (const reqEntity of entityTargets) {
        const res = await resolveMenuItemReference({
          rawName: reqEntity.itemName,
          canteenId: queryCanteenId,
          activeCartCanteenId: currentCart.canteenId,
          recommendedItems: session.recommendedItems,
          lastDiscussedItemId: session.lastDiscussedItemId,
          indexReference: reqEntity.indexReference,
          relativeToPrevious: reqEntity.relativeToPrevious,
        });

        if (res.status === "NOT_FOUND") {
          errorCode = "ITEM_NOT_FOUND";
          errors.push(`"${res.query}" was not found on active campus menus.`);
          continue;
        }
        if (res.status === "UNAVAILABLE") {
          errorCode = "ITEM_UNAVAILABLE";
          errors.push(
            `"${res.item.name}" (${res.item.canteenName}) is currently unavailable or out of stock.`
          );
          continue;
        }
        if (res.status === "AMBIGUOUS") {
          errorCode = "AMBIGUOUS_ITEM";
          clarificationOptions = res.candidates;
          session.recommendedItems = toRecRefs(res.candidates);
          responseText =
            `I found multiple dishes matching "${res.query}". Which one would you like to add?\n` +
            res.candidates.map((c, idx) => `${idx + 1}. ${c.name} (${c.canteenName}) — ₹${c.price}`).join("\n");
          followUps = res.candidates.slice(0, 3).map((c) => `Add ${reqEntity.quantity} ${c.name}`);
          break;
        }

        resolvedDishes.push(res.item);
        resolvedOps.push({
          action: "ADD",
          menuItemId: res.item.id,
          quantity: reqEntity.quantity,
        });
      }

      // If ambiguous clarification already triggered, abort batch without mutating cart
      if (clarificationOptions.length > 0) {
        break;
      }

      // Never partially add when any requested item is unavailable or missing
      if (errors.length > 0 || resolvedOps.length === 0) {
        responseText = `Could not add items to your cart: ${errors.join(" ")}`;
        followUps = ["Show available items", "What's in my cart?"];
        break;
      }

      // Verify all items in the same batch belong to the same canteen before executing
      const batchCanteenIds = Array.from(new Set(resolvedDishes.map((d) => d.canteenId)));
      if (batchCanteenIds.length > 1) {
        errorCode = "CANTEEN_MISMATCH";
        const names = Array.from(new Set(resolvedDishes.map((d) => `${d.name} (${d.canteenName})`)));
        responseText = `These dishes belong to different canteens (${names.join(
          ", "
        )}). Campteen orders must come from one outlet at a time.`;
        followUps = ["What's in my cart?", "Clear cart"];
        break;
      }

      try {
        const batchRes = await executeCartBatch({
          userId: params.userId,
          operations: resolvedOps,
          replaceOnCanteenSwitch: false,
          idempotencyKey: params.idempotencyKey || null,
        });
        currentCart = batchRes.cart;
        cartUpdated = !batchRes.deduplicated;
        if (resolvedDishes.length === 1) {
          session.lastDiscussedItemId = resolvedDishes[0].id;
        }
        resultItems = resolvedDishes;

        const addedLabels = batchRes.appliedChanges.map(
          (ch) => `${ch.newQuantity}× ${ch.name}`
        );
        responseText = batchRes.deduplicated
          ? `Your cart is already up to date (${addedLabels.join(", ")}). Cart total: ₹${currentCart.totalAmount}.`
          : `Added to your ${currentCart.canteenName} cart: ${resolvedDishes
              .map((d, idx) => `${resolvedOps[idx].quantity}× ${d.name}`)
              .join(", ")}. Current tray total: ₹${currentCart.totalAmount}.`;
        followUps = ["What's in my cart?", "Add two more", "Clear cart"];
      } catch (err) {
        if (err instanceof CartValidationError) {
          errorCode = err.code;
          responseText = err.message;
          followUps =
            err.code === "CANTEEN_MISMATCH"
              ? ["Clear cart", "What's in my cart?"]
              : ["What's in my cart?"];
        } else {
          errorCode = "CART_UPDATE_FAILED";
          responseText = "Sorry, the cart update failed due to a server error. No items were changed.";
        }
      }
      break;
    }

    case "UPDATE_QUANTITY":
    case "REMOVE_FROM_CART": {
      const targetEntity = plan.items[0];
      if (!targetEntity || !targetEntity.itemName) {
        errorCode = "INVALID_OPERATION";
        responseText = "Please tell me which dish in your cart you want to update or remove.";
        break;
      }

      // First look inside the customer's existing cart for unambiguous resolution!
      const normQuery = targetEntity.itemName.toLowerCase();
      const cartMatches = currentCart.items.filter(
        (ci) =>
          ci.name.toLowerCase().includes(normQuery) ||
          normQuery.includes(ci.name.toLowerCase())
      );

      let targetId: string | null = null;
      let targetName: string | null = null;

      if (cartMatches.length === 1) {
        targetId = cartMatches[0].id;
        targetName = cartMatches[0].name;
      } else if (cartMatches.length > 1) {
        const exact = cartMatches.find(
          (ci) => ci.name.toLowerCase() === normQuery
        );
        if (exact) {
          targetId = exact.id;
          targetName = exact.name;
        } else {
          errorCode = "AMBIGUOUS_ITEM";
          responseText = `Multiple items in your cart match "${targetEntity.itemName}": ${cartMatches
            .map((c) => c.name)
            .join(", ")}. Which one should I update?`;
          break;
        }
      } else {
        // Fallback: resolve against DB for clearer error if it exists on menu
        const dbRes = await resolveMenuItemReference({
          rawName: targetEntity.itemName,
          canteenId: currentCart.canteenId || queryCanteenId,
          activeCartCanteenId: currentCart.canteenId,
        });
        if (plan.intent === "REMOVE_FROM_CART") {
          errorCode = "ITEM_NOT_IN_CART";
          responseText = `"${targetEntity.itemName}" is not currently in your cart.`;
          followUps = ["What's in my cart?"];
          break;
        }
        if (dbRes.status === "RESOLVED") {
          targetId = dbRes.item.id;
          targetName = dbRes.item.name;
        } else {
          errorCode = "ITEM_NOT_FOUND";
          responseText = `I couldn't find "${targetEntity.itemName}" in your cart or active menu.`;
          break;
        }
      }

      const op: CartBatchOperation =
        plan.intent === "REMOVE_FROM_CART"
          ? { action: "REMOVE", menuItemId: targetId }
          : { action: "SET_QTY", menuItemId: targetId, quantity: targetEntity.quantity };

      try {
        const batchRes = await executeCartBatch({
          userId: params.userId,
          operations: [op],
          idempotencyKey: params.idempotencyKey || null,
        });
        currentCart = batchRes.cart;
        cartUpdated = true;
        if (targetId && plan.intent === "UPDATE_QUANTITY") {
          session.lastDiscussedItemId = targetId;
        }
        responseText =
          plan.intent === "REMOVE_FROM_CART"
            ? `Removed ${targetName} from your cart.${
                currentCart.items.length > 0
                  ? ` Remaining total: ₹${currentCart.totalAmount}.`
                  : " Your cart is now empty."
              }`
            : `Updated ${targetName} quantity to ${targetEntity.quantity}. Cart total: ₹${currentCart.totalAmount}.`;
        followUps = ["What's in my cart?", "Add more items"];
      } catch (err) {
        if (err instanceof CartValidationError) {
          errorCode = err.code;
          responseText = err.message;
        } else {
          errorCode = "CART_UPDATE_FAILED";
          responseText = "Failed to update cart quantity. Please try again.";
        }
      }
      break;
    }

    case "CLEAR_CART": {
      const batchRes = await executeCartBatch({
        userId: params.userId,
        operations: [{ action: "CLEAR" }],
        idempotencyKey: params.idempotencyKey || null,
      });
      currentCart = batchRes.cart;
      cartUpdated = true;
      responseText = "Your cart has been cleared.";
      followUps = ["What's the cheapest item?", "Suggest a meal under ₹100"];
      break;
    }

    case "VIEW_CART":
    case "CART_TOTAL": {
      if (currentCart.items.length === 0) {
        responseText = "Your cart is currently empty. Tell me what you'd like to eat or ask for the cheapest item!";
        followUps = ["What's the cheapest item?", "Suggest a meal under ₹100"];
      } else {
        const lines = currentCart.items
          .map(
            (i) =>
              `• ${i.quantity}× ${i.name} — ₹${i.lineTotal} (₹${i.price} each)`
          )
          .join("\n");
        responseText =
          plan.intent === "CART_TOTAL"
            ? `Cart total from ${currentCart.canteenName}:\n${lines}\nTotal Payable: ₹${currentCart.totalAmount}`
            : `Your current cart (${currentCart.canteenName}):\n${lines}\nTotal: ₹${currentCart.totalAmount}`;
        followUps = ["Clear cart", "Where is my current order?"];
      }
      break;
    }

    case "ORDER_STATUS": {
      const myOrders = await queryRows<RowDataPacket[]>(
        `SELECT order_number, token_number, canteen_name_snapshot, status, payment_status, total_amount, created_at
         FROM orders
         WHERE customer_id = ?
         ORDER BY created_at DESC
         LIMIT 5`,
        [params.userId]
      );
      if (myOrders.length === 0) {
        responseText = "You haven't placed any orders yet.";
        followUps = ["What's the cheapest item?", "What's in my cart?"];
      } else {
        responseText =
          "Your recent Campteen orders:\n" +
          myOrders
            .map((o) => {
              const tokenStr = o.token_number ? ` · Token #${o.token_number}` : "";
              return `• #${o.order_number}${tokenStr} (${o.canteen_name_snapshot}) — ${o.status} (₹${o.total_amount})`;
            })
            .join("\n");
        followUps = ["What's in my cart?", "Show top available dishes"];
      }
      break;
    }

    case "GENERAL_HELP":
    default: {
      responseText =
        "I'm your Campteen Kitchen Guide. Try asking me:\n" +
        "• \"What's the cheapest vegetarian item?\"\n" +
        "• \"Show items under ₹50\" or \"Suggest a meal under ₹100\"\n" +
        "• \"Add 2 samosas and 1 tea\" or \"Increase samosa quantity to 4\"\n" +
        "• \"What's in my cart?\" or \"Where is my current order?\"";
      followUps = [
        "What's the cheapest item?",
        "Show items under ₹50",
        "Suggest a meal under ₹100",
        "What's in my cart?",
      ];
      break;
    }
  }

  const nowIso = new Date().toISOString();
  session.messages.push(
    {
      id: crypto.randomUUID(),
      role: "user",
      text: cleanMessage,
      createdAt: nowIso,
    },
    {
      id: crypto.randomUUID(),
      role: "assistant",
      text: responseText,
      intent: plan.intent,
      items: resultItems,
      clarificationOptions,
      cartUpdated,
      errorCode,
      followUpSuggestions: followUps,
      createdAt: nowIso,
    }
  );
  await saveAiSession(session);

  return {
    sessionKey,
    intent: plan.intent,
    response: responseText,
    items: resultItems,
    clarificationOptions,
    cartUpdated,
    cart: currentCart,
    errorCode,
    followUpSuggestions: followUps,
    messages: session.messages.slice(-24),
  };
}
