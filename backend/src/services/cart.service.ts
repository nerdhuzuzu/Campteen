import crypto from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { queryRows, withTransaction } from "../config/db.js";

export type CartBatchAction = "ADD" | "SET_QTY" | "REMOVE" | "CLEAR";

export interface CartBatchOperation {
  action: CartBatchAction;
  menuItemId?: string;
  quantity?: number;
}

export interface CartItemSummary {
  id: string;
  canteenId: string;
  canteenName: string;
  name: string;
  price: number;
  dietaryType: string;
  imageUrl: string | null;
  quantity: number;
  stockQuantity: number;
  isAvailable: boolean;
  lineTotal: number;
}

export interface CartSummary {
  canteenId: string | null;
  canteenName: string | null;
  items: CartItemSummary[];
  itemCount: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  unavailableItems: Array<{ id: string; name: string }>;
}

export type CartErrorCode =
  | "INVALID_OPERATION"
  | "ITEM_NOT_FOUND"
  | "ITEM_UNAVAILABLE"
  | "INSUFFICIENT_STOCK"
  | "MAX_QUANTITY_EXCEEDED"
  | "CANTEEN_INACTIVE"
  | "CANTEEN_MISMATCH";

export class CartValidationError extends Error {
  code: CartErrorCode;
  statusCode: number;
  details?: Record<string, unknown>;

  constructor(params: {
    message: string;
    code: CartErrorCode;
    statusCode?: number;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = "CartValidationError";
    this.code = params.code;
    this.statusCode = params.statusCode ?? 400;
    this.details = params.details;
  }
}

export const MAX_QTY_PER_ITEM = 30;

async function fetchCartRows(
  conn: PoolConnection | null,
  userId: string
): Promise<RowDataPacket[]> {
  const sql = `SELECT ci.id AS cart_row_id,
                      ci.canteen_id,
                      ci.menu_item_id,
                      ci.quantity,
                      mi.name,
                      mi.price,
                      mi.dietary_type,
                      mi.image_url,
                      mi.stock_quantity,
                      mi.is_available,
                      mi.is_deleted,
                      c.name AS canteen_name,
                      c.status AS canteen_status,
                      c.is_deleted AS canteen_deleted
               FROM customer_cart_items ci
               JOIN menu_items mi ON mi.id = ci.menu_item_id
               JOIN canteens c ON c.id = ci.canteen_id
               WHERE ci.user_id = ?
               ORDER BY ci.created_at ASC`;
  if (conn) {
    const [rows] = await conn.query<RowDataPacket[]>(sql, [userId]);
    return rows;
  }
  return queryRows<RowDataPacket[]>(sql, [userId]);
}

export function buildCartSummaryFromRows(rows: RowDataPacket[]): CartSummary {
  const activeRows = rows.filter(
    (r) => Number(r.is_deleted) === 0 && Number(r.canteen_deleted) === 0
  );
  const unavailableItems = activeRows
    .filter(
      (r) =>
        Number(r.is_available) !== 1 ||
        Number(r.stock_quantity) <= 0 ||
        r.canteen_status !== "ACTIVE"
    )
    .map((r) => ({ id: String(r.menu_item_id), name: String(r.name) }));

  const items: CartItemSummary[] = activeRows.map((r) => {
    const price = Number(r.price);
    const quantity = Number(r.quantity);
    return {
      id: String(r.menu_item_id),
      canteenId: String(r.canteen_id),
      canteenName: String(r.canteen_name),
      name: String(r.name),
      price,
      dietaryType: String(r.dietary_type),
      imageUrl: r.image_url ? String(r.image_url) : null,
      quantity,
      stockQuantity: Number(r.stock_quantity),
      isAvailable:
        Number(r.is_available) === 1 &&
        Number(r.stock_quantity) > 0 &&
        r.canteen_status === "ACTIVE",
      lineTotal: Number((price * quantity).toFixed(2)),
    };
  });

  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = Number(
    items.reduce((sum, i) => sum + i.lineTotal, 0).toFixed(2)
  );
  const taxAmount = 0;
  const totalAmount = Number(subtotal.toFixed(2));

  return {
    canteenId: items[0]?.canteenId ?? null,
    canteenName: items[0]?.canteenName ?? null,
    items,
    itemCount,
    subtotal,
    taxAmount,
    totalAmount,
    unavailableItems,
  };
}

export async function getCustomerCart(userId: string): Promise<CartSummary> {
  const rows = await fetchCartRows(null, userId);
  return buildCartSummaryFromRows(rows);
}

export async function clearCustomerCartTx(
  conn: PoolConnection,
  userId: string
): Promise<void> {
  await conn.execute("DELETE FROM customer_cart_items WHERE user_id = ?", [
    userId,
  ]);
}

export interface ExecuteCartBatchResult {
  cart: CartSummary;
  deduplicated: boolean;
  switchedOutletFrom?: string | null;
  appliedChanges: Array<{
    menuItemId: string;
    name: string;
    action: CartBatchAction;
    previousQuantity: number;
    newQuantity: number;
  }>;
}

/**
 * Executes a transactional, idempotent multi-item cart mutation for an authenticated customer.
 * Always validates item IDs, availability, stock, max quantity, and single-canteen rules against MySQL.
 */
export async function executeCartBatch(params: {
  userId: string;
  operations: CartBatchOperation[];
  replaceOnCanteenSwitch?: boolean;
  idempotencyKey?: string | null;
}): Promise<ExecuteCartBatchResult> {
  const { userId, operations, replaceOnCanteenSwitch = false } = params;
  const idemKey = params.idempotencyKey?.trim() || null;

  if (!operations || operations.length === 0) {
    throw new CartValidationError({
      message: "At least one cart operation is required.",
      code: "INVALID_OPERATION",
    });
  }

  return withTransaction(async (conn) => {
    // Lock customer row first so concurrent retries/double-clicks serialize cleanly
    await conn.query<RowDataPacket[]>(
      "SELECT id FROM users WHERE id = ? FOR UPDATE",
      [userId]
    );

    if (idemKey) {
      const [existingLog] = await conn.query<RowDataPacket[]>(
        "SELECT response_json FROM cart_operation_logs WHERE user_id = ? AND idempotency_key = ? LIMIT 1",
        [userId, idemKey]
      );
      if (existingLog.length > 0) {
        const stored =
          typeof existingLog[0].response_json === "string"
            ? (JSON.parse(existingLog[0].response_json) as ExecuteCartBatchResult)
            : (existingLog[0].response_json as ExecuteCartBatchResult);
        return {
          ...stored,
          cart: buildCartSummaryFromRows(await fetchCartRows(conn, userId)),
          deduplicated: true,
        };
      }
    }

    const [lockedCartRows] = await conn.query<RowDataPacket[]>(
      `SELECT ci.menu_item_id, ci.canteen_id, ci.quantity, c.name AS canteen_name
       FROM customer_cart_items ci
       JOIN canteens c ON c.id = ci.canteen_id
       WHERE ci.user_id = ?
       FOR UPDATE`,
      [userId]
    );

    const qtyByItem = new Map<string, number>();
    const canteenByExistingItem = new Map<string, string>();
    let activeCartCanteenId: string | null = null;
    let activeCartCanteenName: string | null = null;

    for (const row of lockedCartRows) {
      const itemId = String(row.menu_item_id);
      const cId = String(row.canteen_id);
      qtyByItem.set(itemId, Number(row.quantity));
      canteenByExistingItem.set(itemId, cId);
      activeCartCanteenId = cId;
      activeCartCanteenName = String(row.canteen_name);
    }

    const itemIdsNeeded = Array.from(
      new Set(
        operations
          .map((op) => op.menuItemId)
          .filter((id): id is string => Boolean(id))
      )
    );

    const dbItemsMap = new Map<string, RowDataPacket>();
    if (itemIdsNeeded.length > 0) {
      const ph = itemIdsNeeded.map(() => "?").join(",");
      const [dbItems] = await conn.query<RowDataPacket[]>(
        `SELECT mi.*, c.name AS canteen_name, c.status AS canteen_status, c.is_deleted AS canteen_deleted
         FROM menu_items mi
         JOIN canteens c ON c.id = mi.canteen_id
         WHERE mi.id IN (${ph}) AND mi.is_deleted = 0
         FOR UPDATE`,
        itemIdsNeeded
      );
      for (const item of dbItems) {
        dbItemsMap.set(String(item.id), item);
      }
    }

    let switchedOutletFrom: string | null = null;
    const appliedChanges: ExecuteCartBatchResult["appliedChanges"] = [];

    for (const op of operations) {
      if (op.action === "CLEAR") {
        await conn.execute("DELETE FROM customer_cart_items WHERE user_id = ?", [
          userId,
        ]);
        qtyByItem.clear();
        canteenByExistingItem.clear();
        activeCartCanteenId = null;
        activeCartCanteenName = null;
        appliedChanges.push({
          menuItemId: "ALL",
          name: "Cart",
          action: "CLEAR",
          previousQuantity: 0,
          newQuantity: 0,
        });
        continue;
      }

      if (!op.menuItemId) {
        throw new CartValidationError({
          message: "Menu item ID is required for cart updates.",
          code: "INVALID_OPERATION",
        });
      }

      const dbItem = dbItemsMap.get(op.menuItemId);
      if (!dbItem) {
        throw new CartValidationError({
          message: "One or more requested dishes no longer exist on the menu.",
          code: "ITEM_NOT_FOUND",
          statusCode: 404,
          details: { menuItemId: op.menuItemId },
        });
      }

      const itemName = String(dbItem.name);
      const itemCanteenId = String(dbItem.canteen_id);
      const itemCanteenName = String(dbItem.canteen_name);
      const prevQty = qtyByItem.get(op.menuItemId) || 0;

      if (op.action === "REMOVE") {
        if (prevQty > 0) {
          await conn.execute(
            "DELETE FROM customer_cart_items WHERE user_id = ? AND menu_item_id = ?",
            [userId, op.menuItemId]
          );
          qtyByItem.delete(op.menuItemId);
          canteenByExistingItem.delete(op.menuItemId);
          if (qtyByItem.size === 0) {
            activeCartCanteenId = null;
            activeCartCanteenName = null;
          }
          appliedChanges.push({
            menuItemId: op.menuItemId,
            name: itemName,
            action: "REMOVE",
            previousQuantity: prevQty,
            newQuantity: 0,
          });
        }
        continue;
      }

      const rawQty = Number(op.quantity ?? (op.action === "ADD" ? 1 : 0));
      if (!Number.isInteger(rawQty) || rawQty < 0) {
        throw new CartValidationError({
          message: `Invalid quantity (${op.quantity}) for "${itemName}". Quantity must be a whole number.`,
          code: "INVALID_OPERATION",
        });
      }

      if (op.action === "SET_QTY" && rawQty === 0) {
        if (prevQty > 0) {
          await conn.execute(
            "DELETE FROM customer_cart_items WHERE user_id = ? AND menu_item_id = ?",
            [userId, op.menuItemId]
          );
          qtyByItem.delete(op.menuItemId);
          canteenByExistingItem.delete(op.menuItemId);
          if (qtyByItem.size === 0) {
            activeCartCanteenId = null;
            activeCartCanteenName = null;
          }
        }
        appliedChanges.push({
          menuItemId: op.menuItemId,
          name: itemName,
          action: "REMOVE",
          previousQuantity: prevQty,
          newQuantity: 0,
        });
        continue;
      }

      if (op.action === "ADD" && rawQty <= 0) {
        throw new CartValidationError({
          message: `Please specify a positive quantity to add for "${itemName}".`,
          code: "INVALID_OPERATION",
        });
      }

      // Enforce active canteen & item availability + stock
      if (
        Number(dbItem.canteen_deleted) === 1 ||
        dbItem.canteen_status !== "ACTIVE"
      ) {
        throw new CartValidationError({
          message: `"${itemCanteenName}" is currently closed or inactive and cannot accept items.`,
          code: "CANTEEN_INACTIVE",
          details: { canteenName: itemCanteenName },
        });
      }

      if (
        Number(dbItem.is_available) !== 1 ||
        Number(dbItem.stock_quantity) <= 0
      ) {
        throw new CartValidationError({
          message: `"${itemName}" at ${itemCanteenName} is currently unavailable or sold out.`,
          code: "ITEM_UNAVAILABLE",
          details: { menuItemId: op.menuItemId, itemName, canteenName: itemCanteenName },
        });
      }

      // Multi-canteen restriction enforcement
      if (activeCartCanteenId && activeCartCanteenId !== itemCanteenId) {
        if (replaceOnCanteenSwitch) {
          switchedOutletFrom = activeCartCanteenName;
          await conn.execute(
            "DELETE FROM customer_cart_items WHERE user_id = ?",
            [userId]
          );
          qtyByItem.clear();
          canteenByExistingItem.clear();
          activeCartCanteenId = itemCanteenId;
          activeCartCanteenName = itemCanteenName;
        } else {
          throw new CartValidationError({
            message: `Your tray currently has items from "${activeCartCanteenName}". "${itemName}" is from "${itemCanteenName}" — Campteen supports ordering from one outlet per order. Clear your cart first or choose dishes from "${activeCartCanteenName}".`,
            code: "CANTEEN_MISMATCH",
            statusCode: 409,
            details: {
              existingCanteenId: activeCartCanteenId,
              existingCanteenName: activeCartCanteenName,
              requestedCanteenId: itemCanteenId,
              requestedCanteenName: itemCanteenName,
              itemName,
            },
          });
        }
      }

      const effectivePrevQty =
        activeCartCanteenId === itemCanteenId ? prevQty : 0;
      const nextQty =
        op.action === "ADD" ? effectivePrevQty + rawQty : rawQty;

      if (nextQty > MAX_QTY_PER_ITEM) {
        throw new CartValidationError({
          message: `Cannot set "${itemName}" to ${nextQty}. Maximum allowed per item is ${MAX_QTY_PER_ITEM}.`,
          code: "MAX_QUANTITY_EXCEEDED",
        });
      }

      if (nextQty > Number(dbItem.stock_quantity)) {
        throw new CartValidationError({
          message: `Only ${dbItem.stock_quantity} of "${itemName}" available in stock right now (requested ${nextQty}).`,
          code: "INSUFFICIENT_STOCK",
          details: {
            menuItemId: op.menuItemId,
            itemName,
            availableStock: Number(dbItem.stock_quantity),
            requestedQuantity: nextQty,
          },
        });
      }

      await conn.execute(
        `INSERT INTO customer_cart_items (id, user_id, canteen_id, menu_item_id, quantity)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), canteen_id = VALUES(canteen_id)`,
        [crypto.randomUUID(), userId, itemCanteenId, op.menuItemId, nextQty]
      );

      qtyByItem.set(op.menuItemId, nextQty);
      canteenByExistingItem.set(op.menuItemId, itemCanteenId);
      activeCartCanteenId = itemCanteenId;
      activeCartCanteenName = itemCanteenName;

      appliedChanges.push({
        menuItemId: op.menuItemId,
        name: itemName,
        action: op.action,
        previousQuantity: effectivePrevQty,
        newQuantity: nextQty,
      });
    }

    const updatedCart = buildCartSummaryFromRows(await fetchCartRows(conn, userId));
    const responsePayload: ExecuteCartBatchResult = {
      cart: updatedCart,
      deduplicated: false,
      switchedOutletFrom,
      appliedChanges,
    };

    if (idemKey) {
      await conn.execute(
        `INSERT INTO cart_operation_logs (id, user_id, idempotency_key, response_json)
         VALUES (?, ?, ?, ?)`,
        [crypto.randomUUID(), userId, idemKey, JSON.stringify(responsePayload)]
      );
    }

    return responsePayload;
  });
}
