import crypto from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";

export interface InventorySyncResult {
  disabledMenuItemIds: string[];
  reenabledMenuItemIds: string[];
  lowStockItems: Array<{
    id: string;
    itemName: string;
    quantity: number;
    minThreshold: number;
    unit: string;
  }>;
}

/**
 * Re-evaluates all active menu items for a canteen that have ingredient recipes:
 * - Marks a menu item unavailable (`is_available = 0`) if ANY required recipe ingredient is insufficient.
 * - Restores availability (`is_available = 1`) if `stock_quantity > 0` and all recipe ingredients are sufficient.
 */
export async function syncMenuAvailabilityFromRecipes(
  conn: PoolConnection,
  canteenId: string
): Promise<InventorySyncResult> {
  const [recipeRows] = await conn.query<RowDataPacket[]>(
    `SELECT r.menu_item_id,
            r.inventory_id,
            r.quantity_required,
            i.quantity AS inv_quantity,
            i.is_deleted AS inv_deleted,
            mi.is_available AS item_available,
            mi.stock_quantity AS item_stock
     FROM menu_item_recipes r
     JOIN menu_items mi ON mi.id = r.menu_item_id AND mi.is_deleted = 0
     JOIN inventory i ON i.id = r.inventory_id
     WHERE r.canteen_id = ?`,
    [canteenId]
  );

  const byItem = new Map<
    string,
    { currentlyAvailable: boolean; itemStock: number; hasShortage: boolean }
  >();

  for (const row of recipeRows) {
    const itemId = String(row.menu_item_id);
    const entry = byItem.get(itemId) || {
      currentlyAvailable: Number(row.item_available) === 1,
      itemStock: Number(row.item_stock || 0),
      hasShortage: false,
    };
    const isShort =
      Number(row.inv_deleted) === 1 ||
      Number(row.inv_quantity) < Number(row.quantity_required);
    if (isShort) {
      entry.hasShortage = true;
    }
    byItem.set(itemId, entry);
  }

  const disabledMenuItemIds: string[] = [];
  const reenabledMenuItemIds: string[] = [];

  for (const [menuItemId, state] of byItem.entries()) {
    if (state.hasShortage && state.currentlyAvailable) {
      await conn.execute(
        "UPDATE menu_items SET is_available = 0 WHERE id = ? AND canteen_id = ?",
        [menuItemId, canteenId]
      );
      disabledMenuItemIds.push(menuItemId);
    } else if (
      !state.hasShortage &&
      !state.currentlyAvailable &&
      state.itemStock > 0
    ) {
      await conn.execute(
        "UPDATE menu_items SET is_available = 1 WHERE id = ? AND canteen_id = ?",
        [menuItemId, canteenId]
      );
      reenabledMenuItemIds.push(menuItemId);
    }
  }

  const [invRows] = await conn.query<RowDataPacket[]>(
    `SELECT id, item_name, quantity, min_threshold, unit
     FROM inventory
     WHERE canteen_id = ? AND is_deleted = 0 AND quantity <= min_threshold`,
    [canteenId]
  );

  const lowStockItems = invRows.map((i) => ({
    id: String(i.id),
    itemName: String(i.item_name),
    quantity: Number(i.quantity),
    minThreshold: Number(i.min_threshold),
    unit: String(i.unit),
  }));

  return { disabledMenuItemIds, reenabledMenuItemIds, lowStockItems };
}

/**
 * Idempotent transactional deduction of recipe ingredients when an order is confirmed/accepted.
 * Backed by UNIQUE `order_inventory_deductions.order_id` so repeated events never deduct twice.
 */
export async function deductInventoryForOrder(
  conn: PoolConnection,
  params: {
    orderId: string;
    orderNumber: string;
    canteenId: string;
    actorUserId: string | null;
  }
): Promise<{
  alreadyDeducted: boolean;
  deductedCount: number;
  sync: InventorySyncResult | null;
}> {
  const [existing] = await conn.query<RowDataPacket[]>(
    "SELECT id FROM order_inventory_deductions WHERE order_id = ? LIMIT 1 FOR UPDATE",
    [params.orderId]
  );

  if (existing.length > 0) {
    return { alreadyDeducted: true, deductedCount: 0, sync: null };
  }

  // Record deduction guard atomically inside this transaction
  try {
    await conn.execute(
      `INSERT INTO order_inventory_deductions (id, order_id, canteen_id, deducted_by)
       VALUES (?, ?, ?, ?)`,
      [crypto.randomUUID(), params.orderId, params.canteenId, params.actorUserId]
    );
  } catch (err) {
    if ((err as { code?: string })?.code === "ER_DUP_ENTRY") {
      return { alreadyDeducted: true, deductedCount: 0, sync: null };
    }
    throw err;
  }

  const [requirements] = await conn.query<RowDataPacket[]>(
    `SELECT r.inventory_id,
            SUM(oi.quantity * r.quantity_required) AS total_required
     FROM order_items oi
     JOIN menu_item_recipes r
       ON r.menu_item_id = oi.menu_item_id
      AND r.canteen_id = ?
     WHERE oi.order_id = ?
     GROUP BY r.inventory_id`,
    [params.canteenId, params.orderId]
  );

  if (requirements.length === 0) {
    return { alreadyDeducted: false, deductedCount: 0, sync: null };
  }

  let deductedCount = 0;

  for (const reqRow of requirements) {
    const invId = String(reqRow.inventory_id);
    const needed = Number(reqRow.total_required || 0);
    if (needed <= 0) continue;

    const [invRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, quantity, unit_cost
       FROM inventory
       WHERE id = ? AND canteen_id = ? AND is_deleted = 0
       LIMIT 1
       FOR UPDATE`,
      [invId, params.canteenId]
    );

    const inv = invRows[0];
    if (!inv) continue;

    const currentQty = Number(inv.quantity || 0);
    const actualDeducted = Number(Math.min(currentQty, needed).toFixed(3));
    const nextQty = Number(Math.max(0, currentQty - actualDeducted).toFixed(3));

    if (actualDeducted > 0) {
      await conn.execute(
        "UPDATE inventory SET quantity = ? WHERE id = ? AND canteen_id = ?",
        [nextQty, invId, params.canteenId]
      );
      await conn.execute(
        `INSERT INTO inventory_movements
         (id, inventory_id, canteen_id, movement_type, quantity, unit_cost_snapshot, reason, reference_order_id, performed_by)
         VALUES (?, ?, ?, 'CONSUMPTION', ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          invId,
          params.canteenId,
          actualDeducted,
          Number(inv.unit_cost || 0),
          `Order #${params.orderNumber} recipe consumption`,
          params.orderId,
          params.actorUserId,
        ]
      );
      deductedCount++;
    }
  }

  const sync = await syncMenuAvailabilityFromRecipes(conn, params.canteenId);
  return { alreadyDeducted: false, deductedCount, sync };
}
