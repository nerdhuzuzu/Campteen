import type { PoolConnection, RowDataPacket } from "mysql2/promise";

export interface TokenAssignmentResult {
  tokenNumber: number;
  tokenDate: string;
  alreadyAssigned: boolean;
}

/**
 * Formats an order's customer-facing counter pickup token cleanly.
 * Uses sequential per-canteen `token_number` when available, falling back
 * to the 4-digit suffix of `order_number` for historical pre-upgrade orders.
 */
export function formatTokenDisplay(
  tokenNumber?: number | string | null,
  orderNumber?: string | null
): string {
  if (tokenNumber !== undefined && tokenNumber !== null && String(tokenNumber).trim() !== "") {
    return String(tokenNumber);
  }
  const clean = String(orderNumber || "");
  return clean.split("-").pop() || clean;
}

/**
 * Atomically assigns the next sequential pickup token number for a canteen
 * inside an active MySQL transaction, backed by `(canteen_id, token_date, token_number)`.
 * Idempotent: returns the existing token if already assigned to the order.
 */
export async function assignTokenForOrder(
  conn: PoolConnection,
  orderId: string,
  canteenId: string
): Promise<TokenAssignmentResult> {
  const [existingRows] = await conn.query<RowDataPacket[]>(
    `SELECT id, token_number, DATE_FORMAT(token_date, '%Y-%m-%d') AS token_date_str
     FROM orders
     WHERE id = ?
     LIMIT 1
     FOR UPDATE`,
    [orderId]
  );

  const current = existingRows[0];
  if (current && current.token_number !== null && current.token_number !== undefined) {
    return {
      tokenNumber: Number(current.token_number),
      tokenDate:
        current.token_date_str || new Date().toISOString().slice(0, 10),
      alreadyAssigned: true,
    };
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const [dateRows] = await conn.query<RowDataPacket[]>(
      "SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS todayStr"
    );
    const todayStr =
      (dateRows[0]?.todayStr as string) || new Date().toISOString().slice(0, 10);

    const [maxRows] = await conn.query<RowDataPacket[]>(
      `SELECT COALESCE(MAX(token_number), 100) AS maxToken
       FROM orders
       WHERE canteen_id = ? AND token_date = CURDATE()
       FOR UPDATE`,
      [canteenId]
    );
    const nextToken = Number(maxRows[0]?.maxToken || 100) + 1;

    try {
      await conn.execute(
        "UPDATE orders SET token_number = ?, token_date = CURDATE() WHERE id = ?",
        [nextToken, orderId]
      );
      return {
        tokenNumber: nextToken,
        tokenDate: todayStr,
        alreadyAssigned: false,
      };
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "ER_DUP_ENTRY" && attempt < 2) {
        continue;
      }
      throw err;
    }
  }

  throw new Error("Unable to allocate a unique pickup token for this order.");
}
