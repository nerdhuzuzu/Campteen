import { Router, type Request, type Response } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import type { RowDataPacket } from "mysql2/promise";
import { execQuery, queryRows, withTransaction } from "../config/db.js";
import { authenticateV2, requireV2Role } from "../middleware/auth.js";
import { ioV2 } from "../sockets/index.js";
import {
  createGatewayOrder,
  findCapturedPaymentForGatewayOrder,
  getPublicRazorpayStatus,
  toPaise,
  verifyAndCaptureGatewayPayment,
  verifyCheckoutSignature,
  verifyWebhookRawSignature,
} from "../services/razorpay.service.js";
import {
  assignTokenForOrder,
  formatTokenDisplay,
} from "../services/token.service.js";
import { deductInventoryForOrder } from "../services/inventory.service.js";
import {
  dispatchOrderPushNotification,
  getOrCreateVapidKeys,
  removePushSubscription,
  upsertPushSubscription,
} from "../services/push.service.js";

const router = Router();

const createOrderSchema = z.object({
  canteenId: z.string().min(1),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.coerce.number().int().min(1).max(30),
      })
    )
    .min(1, "Cart cannot be empty"),
  paymentMethod: z.enum(["CASH", "RAZORPAY", "WALLET"]).default("CASH"),
  addressId: z.string().optional().nullable(),
  specialInstructions: z.string().max(500).optional().nullable(),
  idempotencyKey: z.string().max(128).optional().nullable(),
});

const verifyPaymentSchema = z.object({
  orderId: z.string().min(1),
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
});

const retryPaymentOrderSchema = z.object({
  orderId: z.string().min(1),
  forceNew: z.boolean().optional().default(false),
});

const failPaymentSchema = z.object({
  orderId: z.string().min(1),
  razorpayOrderId: z.string().optional().nullable(),
  razorpayPaymentId: z.string().optional().nullable(),
  reason: z.string().max(300).optional().nullable(),
  cancelledByUser: z.boolean().optional().default(false),
});

// ── 0. Public Razorpay Gateway Config (Exposes ONLY public Key ID, NEVER Secret) ──
router.get("/public/payment-config", (_req: Request, res: Response) => {
  res.json({
    success: true,
    data: getPublicRazorpayStatus(),
  });
});

// ── 1. Public / Customer: Browse Active Establishments (Excludes Suspended & Archived) ──
router.get("/public/establishments", async (req: Request, res: Response) => {
  const { search, type } = req.query;
  const params: unknown[] = [];
  let whereSql = "WHERE c.status = 'ACTIVE' AND c.is_deleted = 0";

  if (type && type !== "ALL") {
    whereSql += " AND c.type = ?";
    params.push(String(type));
  }
  if (search) {
    whereSql += " AND (c.name LIKE ? OR c.description LIKE ? OR c.location LIKE ?)";
    const s = `%${String(search).trim()}%`;
    params.push(s, s, s);
  }

  const rows = await queryRows<RowDataPacket[]>(
    `SELECT
       c.id,
       c.name,
       c.type,
       c.description,
       c.logo_url,
       c.cover_image_url,
       c.location,
       c.opening_time,
       c.closing_time,
       c.status,
       c.crowd_level,
       c.crowd_count,
       (SELECT COUNT(*) FROM menu_items mi WHERE mi.canteen_id = c.id AND mi.is_deleted = 0 AND mi.is_available = 1) AS available_items_count,
       (SELECT COUNT(*) FROM menu_items mi WHERE mi.canteen_id = c.id AND mi.is_deleted = 0) AS total_items_count,
       COALESCE((SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.canteen_id = c.id AND r.status = 'VISIBLE'), 0) AS avg_rating,
       (SELECT COUNT(*) FROM reviews r WHERE r.canteen_id = c.id AND r.status = 'VISIBLE') AS total_reviews
     FROM canteens c
     ${whereSql}
     ORDER BY c.name ASC`,
    params
  );

  res.json({ success: true, data: rows });
});

// ── 2. Public / Customer: Single Establishment & Menu Catalogue ─────────────
router.get(
  "/public/establishments/:id/menu",
  async (req: Request, res: Response) => {
    const canteenId = String(req.params.id);
    const canteenRows = await queryRows<RowDataPacket[]>(
      `SELECT
         id, name, type, description, logo_url, cover_image_url,
         location, opening_time, closing_time, status, crowd_level, crowd_count
       FROM canteens
       WHERE id = ? AND status = 'ACTIVE' AND is_deleted = 0
       LIMIT 1`,
      [canteenId]
    );

    const canteen = canteenRows[0];
    if (!canteen) {
      res.status(404).json({
        success: false,
        error: "Establishment not found or currently inactive.",
      });
      return;
    }

    const categories = await queryRows<RowDataPacket[]>(
      `SELECT id, canteen_id, name, description, sort_order
       FROM menu_categories
       WHERE canteen_id = ? AND is_active = 1
       ORDER BY sort_order ASC, name ASC`,
      [canteenId]
    );

    const items = await queryRows<RowDataPacket[]>(
      `SELECT
         mi.id,
         mi.canteen_id,
         mi.category_id,
         mc.name AS category_name,
         mi.name,
         mi.description,
         mi.price,
         mi.dietary_type,
         mi.preparation_time,
         mi.stock_quantity,
         mi.is_available,
         mi.image_url,
         mi.avg_rating,
         mi.total_reviews
       FROM menu_items mi
       LEFT JOIN menu_categories mc ON mc.id = mi.category_id
       WHERE mi.canteen_id = ? AND mi.is_deleted = 0
       ORDER BY mi.is_available DESC, mi.name ASC`,
      [canteenId]
    );

    res.json({
      success: true,
      data: {
        establishment: canteen,
        categories,
        items,
      },
    });
  }
);

// ── 3. Public / Customer: QR Token Lookup ───────────────────────────────────
router.get("/public/qr/:token", async (req: Request, res: Response) => {
  const token = String(req.params.token);
  const rows = await queryRows<RowDataPacket[]>(
    "SELECT * FROM canteens WHERE qr_token = ? AND status = 'ACTIVE' AND is_deleted = 0 LIMIT 1",
    [token]
  );

  if (rows.length === 0) {
    res.status(404).json({
      success: false,
      error: "Invalid QR code or establishment is not currently active.",
    });
    return;
  }

  const items = await queryRows<RowDataPacket[]>(
    "SELECT * FROM menu_items WHERE canteen_id = ? AND is_deleted = 0 AND is_available = 1",
    [rows[0].id]
  );

  res.json({
    success: true,
    data: {
      establishment: rows[0],
      items,
    },
  });
});

// ── 3b. Public Persistent Media Endpoint (Serves Food Images from MySQL LONGBLOB across redeployments) ──
router.get("/public/media/:imageId", async (req: Request, res: Response) => {
  const imageId = String(req.params.imageId || "").trim();
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT mime_type, image_data, file_name, size_bytes
     FROM menu_images
     WHERE id = ? OR file_name = ?
     LIMIT 1`,
    [imageId, imageId]
  );

  const img = rows[0];
  if (!img || !img.image_data) {
    res.status(404).json({
      success: false,
      error: "Image asset not found.",
    });
    return;
  }

  res.setHeader("Content-Type", img.mime_type || "image/jpeg");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.send(img.image_data);
});

// ── 3b. Public / Canteen Live Token Pickup Display Board (Read-Only, Non-PII) ──
router.get(
  "/public/pickup/:canteenId",
  async (req: Request, res: Response) => {
    const canteenId = String(req.params.canteenId);
    const canteenRows = await queryRows<RowDataPacket[]>(
      `SELECT id, name, type, location, opening_time, closing_time, status, crowd_level
       FROM canteens
       WHERE id = ? AND status = 'ACTIVE' AND is_deleted = 0
       LIMIT 1`,
      [canteenId]
    );
    const canteen = canteenRows[0];
    if (!canteen) {
      res.status(404).json({
        success: false,
        error: "Outlet not found or currently inactive.",
      });
      return;
    }

    const activeOrders = await queryRows<RowDataPacket[]>(
      `SELECT o.id,
              o.order_number,
              o.token_number,
              o.status,
              o.payment_method,
              o.payment_status,
              o.created_at,
              o.ready_at,
              o.updated_at,
              (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS items_count
       FROM orders o
       WHERE o.canteen_id = ?
         AND o.status IN ('ACCEPTED', 'PREPARING', 'READY')
         AND (o.payment_method != 'RAZORPAY' OR o.payment_status = 'PAID')
       ORDER BY
         CASE o.status
           WHEN 'READY' THEN 0
           WHEN 'PREPARING' THEN 1
           ELSE 2
         END ASC,
         COALESCE(o.ready_at, o.updated_at, o.created_at) ASC`,
      [canteenId]
    );

    const mapped = activeOrders.map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      tokenNumber: o.token_number ? Number(o.token_number) : null,
      pickupToken: formatTokenDisplay(o.token_number, o.order_number),
      status: o.status,
      itemsCount: Number(o.items_count || 1),
      createdAt: o.created_at,
      readyAt: o.ready_at,
      updatedAt: o.updated_at,
    }));

    res.json({
      success: true,
      data: {
        establishment: canteen,
        readyOrders: mapped.filter((o) => o.status === "READY"),
        preparingOrders: mapped.filter(
          (o) => o.status === "PREPARING" || o.status === "ACCEPTED"
        ),
        serverTime: new Date().toISOString(),
      },
    });
  }
);

// ── 4. Customer: Transactional Order Checkout (Server-Side Pricing & Snapshots) ──
router.post(
  "/customer/orders",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    try {
      const parsed = createOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: "Invalid order request.",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const d = parsed.data;
      const customerId = req.user!.id;

      // Idempotency duplicate submission prevention
      if (d.idempotencyKey) {
        const existing = await queryRows<RowDataPacket[]>(
          "SELECT * FROM orders WHERE idempotency_key = ? AND customer_id = ? LIMIT 1",
          [d.idempotencyKey, customerId]
        );
        if (existing.length > 0) {
          const items = await queryRows<RowDataPacket[]>(
            "SELECT * FROM order_items WHERE order_id = ?",
            [existing[0].id]
          );
          const payRows = await queryRows<RowDataPacket[]>(
            "SELECT id, gateway_order_id, gateway_payment_id, transaction_ref, status, payment_channel, amount, currency FROM payments WHERE order_id = ? LIMIT 1",
            [existing[0].id]
          );
          const pay = payRows[0];
          res.status(200).json({
            success: true,
            message: "Returned existing idempotent order.",
            data: {
              ...existing[0],
              items,
              gatewayOrderId: pay?.gateway_order_id || null,
              transactionRef: pay?.transaction_ref || null,
              paymentRecordId: pay?.id || null,
              amountPaise: toPaise(existing[0].total_amount),
              currency: pay?.currency || "INR",
              razorpayKeyId: getPublicRazorpayStatus().keyId,
              discountAmount: 0,
            },
          });
          return;
        }
      }

      // Verify establishment is ACTIVE (blocks SUSPENDED or ARCHIVED establishments)
      const canteenRows = await queryRows<RowDataPacket[]>(
        "SELECT * FROM canteens WHERE id = ? LIMIT 1",
        [d.canteenId]
      );
      const canteen = canteenRows[0];
      if (!canteen || canteen.is_deleted === 1) {
        res.status(404).json({
          success: false,
          error: "Establishment not found.",
        });
        return;
      }

      if (canteen.status !== "ACTIVE") {
        res.status(400).json({
          success: false,
          error: `"${canteen.name}" is currently ${canteen.status} and is not accepting new orders.`,
        });
        return;
      }

      // Check if customer has enabled a strict monthly spending restriction (Section 7.3)
      const currentMonthYear = new Date().toISOString().slice(0, 7);
      const budgetRows = await queryRows<RowDataPacket[]>(
        "SELECT * FROM customer_budgets WHERE user_id = ? AND month_year = ? LIMIT 1",
        [customerId, currentMonthYear]
      );
      const prefRows = await queryRows<RowDataPacket[]>(
        "SELECT * FROM customer_preferences WHERE user_id = ? LIMIT 1",
        [customerId]
      );

      const budgetRecord = budgetRows[0];
      const prefRecord = prefRows[0];
      const isBudgetEnabled =
        budgetRecord !== undefined
          ? Number(budgetRecord.is_enabled) === 1
          : prefRecord !== undefined
            ? Number(prefRecord.budget_enabled) === 1
            : false;
      const isStrictRestricted =
        budgetRecord !== undefined
          ? Number(budgetRecord.restrict_spending) === 1
          : prefRecord !== undefined
            ? Number(prefRecord.restrict_spending) === 1
            : false;
      const activeMonthlyLimit = Number(
        budgetRecord?.monthly_limit ?? prefRecord?.default_monthly_budget ?? 0
      );

      if (isBudgetEnabled && isStrictRestricted && activeMonthlyLimit > 0) {
        // Compute current month's net spending + projected order total
        const [monthSpentRow] = await queryRows<RowDataPacket[]>(
          `SELECT COALESCE(SUM(total_amount), 0) AS netSpent
           FROM orders
           WHERE customer_id = ?
             AND DATE_FORMAT(created_at, '%Y-%m') = ?
             AND status NOT IN ('REJECTED', 'CANCELLED')
             AND payment_status != 'REFUNDED'`,
          [customerId, currentMonthYear]
        );
        let projectedSubtotal = 0;
        for (const reqItem of d.items) {
          const [pItem] = await queryRows<RowDataPacket[]>(
            "SELECT price FROM menu_items WHERE id = ? LIMIT 1",
            [reqItem.menuItemId]
          );
          if (pItem) {
            projectedSubtotal += Number(pItem.price) * reqItem.quantity;
          }
        }
        const projectedOrderTotal = Number(
          (projectedSubtotal * 1.05).toFixed(2)
        );
        const currentMonthSpent = Number(monthSpentRow?.netSpent || 0);
        if (currentMonthSpent + projectedOrderTotal > activeMonthlyLimit) {
          res.status(400).json({
            success: false,
            error: `Monthly spending restriction reached: Your limit for ${currentMonthYear} is ₹${activeMonthlyLimit.toFixed(
              2
            )} (already spent ₹${currentMonthSpent.toFixed(
              2
            )}). You can adjust or disable your budget restriction in Spending Analytics.`,
            failureCategory: "MONTHLY_BUDGET_RESTRICTION_EXCEEDED",
          });
          return;
        }
      }

      let addressSnapshot: string | null = null;
      if (d.addressId) {
        const addrRows = await queryRows<RowDataPacket[]>(
          "SELECT * FROM addresses WHERE id = ? AND user_id = ? LIMIT 1",
          [d.addressId, customerId]
        );
        if (addrRows[0]) {
          addressSnapshot = `${addrRows[0].label}: ${addrRows[0].building_or_block}${
            addrRows[0].room_or_landmark ? `, ${addrRows[0].room_or_landmark}` : ""
          }`;
        }
      }

      const orderId = crypto.randomUUID();
      const orderNumber = `CB2-${new Date()
        .toISOString()
        .slice(0, 10)
        .replace(/-/g, "")}-${crypto.randomInt(1000, 9999)}`;

      const createdResult = await withTransaction(async (conn) => {
        let subtotal = 0;
        const snapshots: Array<{
          menuItemId: string;
          nameSnapshot: string;
          unitPriceSnapshot: number;
          quantity: number;
          lineTotal: number;
        }> = [];

        // Lock and validate each menu item server-side
        for (const reqItem of d.items) {
          const [itemRows] = await conn.query<RowDataPacket[]>(
            "SELECT * FROM menu_items WHERE id = ? AND canteen_id = ? AND is_deleted = 0 FOR UPDATE",
            [reqItem.menuItemId, canteen.id]
          );

          const dbItem = itemRows[0];
          if (!dbItem) {
            throw new Error(
              `Menu item ${reqItem.menuItemId} does not belong to ${canteen.name}.`
            );
          }

          if (dbItem.is_available !== 1 || Number(dbItem.stock_quantity) < reqItem.quantity) {
            throw new Error(
              `"${dbItem.name}" is unavailable or has insufficient stock (${dbItem.stock_quantity} left).`
            );
          }

          const unitPrice = Number(dbItem.price);
          const lineTotal = Number((unitPrice * reqItem.quantity).toFixed(2));
          subtotal = Number((subtotal + lineTotal).toFixed(2));

          const nextStock = Number(dbItem.stock_quantity) - reqItem.quantity;
          await conn.execute(
            `UPDATE menu_items
             SET stock_quantity = ?,
                 is_available = ?,
                 total_orders = total_orders + ?
             WHERE id = ?`,
            [nextStock, nextStock > 0 ? 1 : 0, reqItem.quantity, dbItem.id]
          );

          snapshots.push({
            menuItemId: dbItem.id,
            nameSnapshot: dbItem.name,
            unitPriceSnapshot: unitPrice,
            quantity: reqItem.quantity,
            lineTotal,
          });
        }

        const taxAmount = Number((subtotal * 0.05).toFixed(2)); // 5% GST
        const totalAmount = Number((subtotal + taxAmount).toFixed(2));

        let paymentStatus: "PENDING" | "PAID" = "PENDING";
        let gatewayOrderId: string | null = null;
        let paymentChannel: string | null = d.paymentMethod;
        let initialGatewayPayStatus: "PENDING" | "SUCCESS" = "PENDING";

        // If paying via WALLET, verify and deduct customer wallet balance atomically
        if (d.paymentMethod === "WALLET") {
          const [uRows] = await conn.query<RowDataPacket[]>(
            "SELECT wallet_balance FROM users WHERE id = ? FOR UPDATE",
            [customerId]
          );
          const currentBalance = Number(uRows[0]?.wallet_balance || 0);
          if (currentBalance < totalAmount) {
            throw new Error(
              `Insufficient wallet balance (₹${currentBalance.toFixed(
                2
              )} available, ₹${totalAmount.toFixed(2)} required).`
            );
          }
          const balanceAfter = Number((currentBalance - totalAmount).toFixed(2));
          await conn.execute(
            "UPDATE users SET wallet_balance = ? WHERE id = ?",
            [balanceAfter, customerId]
          );
          await conn.execute(
            `INSERT INTO wallet_ledger (id, user_id, entry_type, amount, balance_after, reference_id, description)
             VALUES (?, ?, 'DEBIT', ?, ?, ?, ?)`,
            [
              crypto.randomUUID(),
              customerId,
              totalAmount,
              balanceAfter,
              orderId,
              `Order ${orderNumber} at ${canteen.name}`,
            ]
          );
          paymentStatus = "PAID";
          initialGatewayPayStatus = "SUCCESS";
          paymentChannel = "WALLET";
        } else if (d.paymentMethod === "RAZORPAY") {
          const gatewayOrder = await createGatewayOrder({
            amountInr: totalAmount,
            receipt: orderNumber,
            notes: {
              orderId,
              orderNumber,
              canteenId: canteen.id,
              customerId,
            },
          });
          gatewayOrderId = gatewayOrder.razorpayOrderId;
          paymentChannel = "ONLINE";
        } else {
          paymentChannel = "CASH";
        }

        // Insert order with permanent canteen_id AND historical canteen_name_snapshot
        await conn.execute(
          `INSERT INTO orders
           (id, order_number, customer_id, canteen_id, canteen_name_snapshot, status,
            subtotal, tax_amount, total_amount, payment_method, payment_status,
            delivery_address_snapshot, special_instructions, idempotency_key)
           VALUES (?, ?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            orderId,
            orderNumber,
            customerId,
            canteen.id,
            canteen.name,
            subtotal,
            taxAmount,
            totalAmount,
            d.paymentMethod,
            paymentStatus,
            addressSnapshot,
            d.specialInstructions || null,
            d.idempotencyKey || null,
          ]
        );

        for (const snap of snapshots) {
          await conn.execute(
            `INSERT INTO order_items
             (id, order_id, menu_item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              crypto.randomUUID(),
              orderId,
              snap.menuItemId,
              snap.nameSnapshot,
              snap.unitPriceSnapshot,
              snap.quantity,
              snap.lineTotal,
            ]
          );
        }

        // Confirmed CASH / WALLET orders immediately receive a unique sequential token
        let assignedTokenNumber: number | null = null;
        let menuAvailabilityChanged = false;
        if (d.paymentMethod === "CASH" || d.paymentMethod === "WALLET") {
          const tokenRes = await assignTokenForOrder(conn, orderId, canteen.id);
          assignedTokenNumber = tokenRes.tokenNumber;
        }
        if (d.paymentMethod === "WALLET") {
          const invRes = await deductInventoryForOrder(conn, {
            orderId,
            orderNumber,
            canteenId: canteen.id,
            actorUserId: customerId,
          });
          menuAvailabilityChanged = Boolean(
            invRes.sync && invRes.sync.disabledMenuItemIds.length > 0
          );
        }

        const paymentId = crypto.randomUUID();
        const txRef = `TXN-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        await conn.execute(
          `INSERT INTO payments
           (id, order_id, user_id, canteen_id, canteen_name_snapshot, amount, currency,
            method, status, gateway_order_id, payment_channel, paid_at, transaction_ref, idempotency_key)
           VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?)`,
          [
            paymentId,
            orderId,
            customerId,
            canteen.id,
            canteen.name,
            totalAmount,
            d.paymentMethod,
            initialGatewayPayStatus,
            gatewayOrderId,
            paymentChannel,
            initialGatewayPayStatus === "SUCCESS" ? new Date() : null,
            txRef,
            d.idempotencyKey || null,
          ]
        );

        return {
          orderId,
          orderNumber,
          tokenNumber: assignedTokenNumber,
          menuAvailabilityChanged,
          subtotal,
          taxAmount,
          totalAmount,
          paymentStatus,
          gatewayOrderId,
          transactionRef: txRef,
          paymentRecordId: paymentId,
          snapshots,
        };
      });

      const [orderRecord] = await queryRows<RowDataPacket[]>(
        "SELECT * FROM orders WHERE id = ?",
        [orderId]
      );
      const orderItems = await queryRows<RowDataPacket[]>(
        "SELECT * FROM order_items WHERE order_id = ?",
        [orderId]
      );

      const pickupTokenDisplay = formatTokenDisplay(
        orderRecord.token_number,
        orderRecord.order_number
      );

      // Immediately notify manager & admin via Socket.IO after DB commit
      if (ioV2) {
        const eventPayload = {
          ...orderRecord,
          pickupToken: pickupTokenDisplay,
          items: orderItems,
          transaction_ref: createdResult.transactionRef,
          gateway_order_id: createdResult.gatewayOrderId,
        };
        ioV2
          .to(`establishment:${canteen.id}`)
          .emit("order:created", eventPayload);
        ioV2.to("admin").emit("order:created", eventPayload);
        if (createdResult.menuAvailabilityChanged) {
          ioV2.to("public").emit("menu:updated", { canteenId: canteen.id });
        }
      }

      if (d.paymentMethod === "CASH" || d.paymentMethod === "WALLET") {
        void dispatchOrderPushNotification({
          userId: customerId,
          orderId,
          orderNumber: createdResult.orderNumber,
          pickupToken: pickupTokenDisplay,
          canteenName: canteen.name,
          status: "PLACED",
        }).catch(() => {});
      }

      res.status(201).json({
        success: true,
        message:
          d.paymentMethod === "RAZORPAY"
            ? `Order ${createdResult.orderNumber} initialized. Complete Razorpay payment to confirm.`
            : `Order ${createdResult.orderNumber} placed successfully.`,
        data: {
          ...orderRecord,
          pickupToken: pickupTokenDisplay,
          items: orderItems,
          gatewayOrderId: createdResult.gatewayOrderId,
          amountPaise: toPaise(createdResult.totalAmount),
          currency: "INR",
          razorpayKeyId: getPublicRazorpayStatus().keyId,
          transactionRef: createdResult.transactionRef,
          paymentRecordId: createdResult.paymentRecordId,
          discountAmount: 0,
        },
      });
    } catch (err) {
      res.status(400).json({
        success: false,
        error: (err as Error).message || "Checkout failed.",
      });
    }
  }
);

// ── 4b. Retry / Recreate Razorpay Order for Existing Pending/Failed Order (Prevents Duplicate Orders) ──
router.post(
  "/customer/payments/create-order",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    try {
      const parsed = retryPaymentOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: "Invalid order ID for payment.",
        });
        return;
      }

      const { orderId, forceNew } = parsed.data;
      const customerId = req.user!.id;

      const outcome = await withTransaction(async (conn) => {
        const [orderRows] = await conn.query<RowDataPacket[]>(
          "SELECT * FROM orders WHERE id = ? AND customer_id = ? LIMIT 1 FOR UPDATE",
          [orderId, customerId]
        );
        const order = orderRows[0];
        if (!order) {
          throw Object.assign(new Error("Order not found."), { statusCode: 404 });
        }
        if (order.payment_method !== "RAZORPAY") {
          throw Object.assign(
            new Error("This order is not configured for online Razorpay payment."),
            { statusCode: 400 }
          );
        }
        if (order.payment_status === "PAID") {
          return {
            alreadyPaid: true,
            order,
          };
        }
        if (order.status === "REJECTED" || order.status === "CANCELLED") {
          throw Object.assign(
            new Error(`Cannot pay for an order that is ${order.status}.`),
            { statusCode: 400 }
          );
        }

        const [payRows] = await conn.query<RowDataPacket[]>(
          "SELECT * FROM payments WHERE order_id = ? LIMIT 1 FOR UPDATE",
          [orderId]
        );
        const payment = payRows[0];

        // If a Razorpay order already exists and wasn't explicitly forced new, check if customer already paid!
        if (payment?.gateway_order_id && !forceNew && payment.status === "PENDING") {
          try {
            const reconciliation = await findCapturedPaymentForGatewayOrder({
              razorpayOrderId: String(payment.gateway_order_id),
              expectedAmountInr: Number(order.total_amount),
              expectedCurrency: String(payment.currency || "INR"),
            });
            if (reconciliation.found && reconciliation.razorpayPaymentId) {
              await conn.execute(
                "UPDATE orders SET payment_status = 'PAID' WHERE id = ?",
                [orderId]
              );
              await conn.execute(
                `UPDATE payments
                 SET status = 'SUCCESS', gateway_payment_id = ?, payment_channel = ?, failure_reason = NULL, paid_at = NOW()
                 WHERE id = ?`,
                [
                  reconciliation.razorpayPaymentId,
                  reconciliation.paymentChannel || "ONLINE",
                  payment.id,
                ]
              );
              return {
                alreadyPaid: true,
                reconciled: true,
                order,
                razorpayPaymentId: reconciliation.razorpayPaymentId,
                transactionRef: payment.transaction_ref,
              };
            }
          } catch {
            // Proceed to issue fresh Razorpay order below
          }
        }

        const gatewayOrder = await createGatewayOrder({
          amountInr: Number(order.total_amount),
          receipt: String(order.order_number),
          notes: {
            orderId: order.id,
            orderNumber: order.order_number,
            canteenId: order.canteen_id,
            customerId,
            retry: "true",
          },
        });

        if (payment) {
          await conn.execute(
            `UPDATE payments
             SET gateway_order_id = ?, status = 'PENDING', failure_reason = NULL, updated_at = NOW()
             WHERE id = ?`,
            [gatewayOrder.razorpayOrderId, payment.id]
          );
        } else {
          await conn.execute(
            `INSERT INTO payments
             (id, order_id, user_id, canteen_id, canteen_name_snapshot, amount, currency,
              method, status, gateway_order_id, payment_channel, transaction_ref)
             VALUES (?, ?, ?, ?, ?, ?, 'INR', 'RAZORPAY', 'PENDING', ?, 'ONLINE', ?)`,
            [
              crypto.randomUUID(),
              orderId,
              customerId,
              order.canteen_id,
              order.canteen_name_snapshot,
              Number(order.total_amount),
              gatewayOrder.razorpayOrderId,
              `TXN-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
            ]
          );
        }

        await conn.execute(
          "UPDATE orders SET payment_status = 'PENDING' WHERE id = ?",
          [orderId]
        );

        return {
          alreadyPaid: false,
          order,
          gatewayOrderId: gatewayOrder.razorpayOrderId,
          amountPaise: gatewayOrder.amountPaise,
          currency: gatewayOrder.currency,
          transactionRef: payment?.transaction_ref || null,
        };
      });

      if (outcome.alreadyPaid) {
        if (ioV2 && outcome.reconciled) {
          ioV2.to(`user:${customerId}`).emit("order:updated", {
            orderId,
            paymentStatus: "PAID",
          });
          ioV2
            .to(`establishment:${outcome.order.canteen_id}`)
            .emit("order:updated", { orderId, paymentStatus: "PAID" });
          ioV2.to("admin").emit("payment:updated", { orderId, status: "SUCCESS" });
        }
        res.json({
          success: true,
          alreadyPaid: true,
          message: "Payment for this order is already confirmed.",
          data: {
            orderId,
            orderNumber: outcome.order.order_number,
            razorpayPaymentId: outcome.razorpayPaymentId || null,
            transactionRef: outcome.transactionRef || null,
          },
        });
        return;
      }

      res.json({
        success: true,
        alreadyPaid: false,
        data: {
          orderId: outcome.order.id,
          orderNumber: outcome.order.order_number,
          canteenName: outcome.order.canteen_name_snapshot,
          totalAmount: Number(outcome.order.total_amount),
          gatewayOrderId: outcome.gatewayOrderId,
          amountPaise: outcome.amountPaise,
          currency: outcome.currency,
          razorpayKeyId: getPublicRazorpayStatus().keyId,
          transactionRef: outcome.transactionRef,
        },
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 400;
      res.status(status).json({
        success: false,
        error: (err as Error).message || "Could not prepare Razorpay order.",
      });
    }
  }
);

// ── 5. Razorpay HMAC-SHA256 Payment Signature & Gateway Amount Verification ─
router.post(
  "/customer/payments/verify",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const parsed = verifyPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: "Invalid payment verification payload.",
      });
      return;
    }

    const { orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature } =
      parsed.data;
    const customerId = req.user!.id;

    try {
      const result = await withTransaction(async (conn) => {
        const [orderRows] = await conn.query<RowDataPacket[]>(
          "SELECT * FROM orders WHERE id = ? AND customer_id = ? LIMIT 1 FOR UPDATE",
          [orderId, customerId]
        );
        const order = orderRows[0];
        if (!order) {
          throw Object.assign(new Error("Order not found for this customer."), {
            statusCode: 404,
          });
        }
        if (order.payment_method !== "RAZORPAY") {
          throw Object.assign(
            new Error("Order payment method is not RAZORPAY."),
            { statusCode: 400 }
          );
        }

        const [payRows] = await conn.query<RowDataPacket[]>(
          "SELECT * FROM payments WHERE order_id = ? LIMIT 1 FOR UPDATE",
          [orderId]
        );
        const payment = payRows[0];
        if (!payment) {
          throw Object.assign(new Error("Payment record not found for order."), {
            statusCode: 404,
          });
        }

        if (
          payment.gateway_order_id &&
          payment.gateway_order_id !== razorpayOrderId
        ) {
          throw Object.assign(
            new Error("Razorpay order ID does not match this order."),
            { statusCode: 400 }
          );
        }

        // Idempotent duplicate callback handling
        if (
          order.payment_status === "PAID" &&
          (payment.status === "SUCCESS" || payment.status === "CAPTURED")
        ) {
          if (payment.gateway_payment_id === razorpayPaymentId) {
            return {
              alreadyVerified: true,
              order,
              payment,
            };
          }
          throw Object.assign(
            new Error(
              "Order has already been paid with a different transaction."
            ),
            { statusCode: 409 }
          );
        }

        // 1. Verify HMAC-SHA256 Signature
        const validSig = verifyCheckoutSignature({
          razorpayOrderId,
          razorpayPaymentId,
          razorpaySignature,
        });

        if (!validSig) {
          await conn.execute(
            `INSERT INTO audit_logs
             (id, actor_id, actor_role, canteen_id, entity_type, entity_id, action, metadata, ip_address)
             VALUES (?, ?, 'CUSTOMER', ?, 'PAYMENT', ?, 'INVALID_PAYMENT_SIGNATURE', ?, ?)`,
            [
              crypto.randomUUID(),
              customerId,
              order.canteen_id,
              orderId,
              JSON.stringify({ razorpayOrderId, razorpayPaymentId }),
              req.ip || null,
            ]
          );
          throw Object.assign(
            new Error("Payment signature verification failed."),
            { statusCode: 400 }
          );
        }

        // 2. Authoritative Razorpay Gateway Fetch (Verifies amount, currency, order_id, capture status)
        const gatewayCheck = await verifyAndCaptureGatewayPayment({
          razorpayOrderId,
          razorpayPaymentId,
          expectedAmountInr: Number(order.total_amount),
          expectedCurrency: String(payment.currency || "INR"),
        });

        if (!gatewayCheck.verified) {
          await conn.execute(
            `INSERT INTO audit_logs
             (id, actor_id, actor_role, canteen_id, entity_type, entity_id, action, metadata, ip_address)
             VALUES (?, ?, 'CUSTOMER', ?, 'PAYMENT', ?, 'PAYMENT_VERIFICATION_FAILED', ?, ?)`,
            [
              crypto.randomUUID(),
              customerId,
              order.canteen_id,
              orderId,
              JSON.stringify({
                razorpayOrderId,
                razorpayPaymentId,
                reason: gatewayCheck.reason,
                gatewayStatus: gatewayCheck.status,
              }),
              req.ip || null,
            ]
          );
          if (gatewayCheck.status === "failed") {
            await conn.execute(
              "UPDATE payments SET status = 'FAILED', gateway_payment_id = ?, failure_reason = ? WHERE id = ?",
              [razorpayPaymentId, gatewayCheck.reason || "Payment failed", payment.id]
            );
            await conn.execute(
              "UPDATE orders SET payment_status = 'FAILED' WHERE id = ?",
              [orderId]
            );
          }
          throw Object.assign(
            new Error(gatewayCheck.reason || "Payment gateway verification failed."),
            { statusCode: 400 }
          );
        }

        const paidAt = new Date();
        await conn.execute(
          "UPDATE orders SET payment_status = 'PAID' WHERE id = ? AND customer_id = ?",
          [orderId, customerId]
        );
        const tokenRes = await assignTokenForOrder(
          conn,
          orderId,
          String(order.canteen_id)
        );
        order.token_number = tokenRes.tokenNumber;
        await deductInventoryForOrder(conn, {
          orderId,
          orderNumber: String(order.order_number),
          canteenId: String(order.canteen_id),
          actorUserId: customerId,
        });

        await conn.execute(
          `UPDATE payments
           SET status = 'SUCCESS',
               gateway_order_id = ?,
               gateway_payment_id = ?,
               gateway_signature = ?,
               payment_channel = ?,
               failure_reason = NULL,
               paid_at = ?
           WHERE id = ?`,
          [
            razorpayOrderId,
            razorpayPaymentId,
            razorpaySignature,
            gatewayCheck.paymentChannel || "ONLINE",
            paidAt,
            payment.id,
          ]
        );

        await conn.execute(
          `INSERT INTO audit_logs
           (id, actor_id, actor_role, canteen_id, entity_type, entity_id, action, metadata, ip_address)
           VALUES (?, ?, 'CUSTOMER', ?, 'PAYMENT', ?, 'PAYMENT_VERIFIED', ?, ?)`,
          [
            crypto.randomUUID(),
            customerId,
            order.canteen_id,
            orderId,
            JSON.stringify({
              orderNumber: order.order_number,
              amount: Number(order.total_amount),
              razorpayOrderId,
              razorpayPaymentId,
              paymentChannel: gatewayCheck.paymentChannel,
            }),
            req.ip || null,
          ]
        );

        await conn.execute(
          `INSERT INTO notifications (id, user_id, title, message, type, metadata)
           VALUES (?, ?, ?, ?, 'PAYMENT_SUCCESS', ?)`,
          [
            crypto.randomUUID(),
            customerId,
            `Payment Confirmed for #${order.order_number}`,
            `₹${Number(order.total_amount).toFixed(2)} paid via ${
              gatewayCheck.paymentChannel || "Razorpay"
            }. Show your Pickup Token at ${order.canteen_name_snapshot}.`,
            JSON.stringify({ orderId, razorpayPaymentId }),
          ]
        );

        return {
          alreadyVerified: false,
          order,
          payment: {
            ...payment,
            status: "SUCCESS",
            gateway_payment_id: razorpayPaymentId,
            payment_channel: gatewayCheck.paymentChannel,
            paid_at: paidAt.toISOString(),
          },
        };
      });

      const pickupToken = formatTokenDisplay(
        result.order.token_number,
        result.order.order_number
      );

      if (ioV2 && !result.alreadyVerified) {
        const payload = {
          orderId,
          orderNumber: result.order.order_number,
          tokenNumber: result.order.token_number
            ? Number(result.order.token_number)
            : null,
          pickupToken,
          canteenId: result.order.canteen_id,
          customerId,
          paymentStatus: "PAID",
          razorpayPaymentId,
        };
        ioV2.to(`user:${customerId}`).emit("order:updated", payload);
        ioV2
          .to(`establishment:${result.order.canteen_id}`)
          .emit("order:updated", payload);
        ioV2.to("admin").emit("payment:updated", payload);
      }

      if (!result.alreadyVerified) {
        void dispatchOrderPushNotification({
          userId: customerId,
          orderId,
          orderNumber: String(result.order.order_number),
          pickupToken,
          canteenName: String(result.order.canteen_name_snapshot || "Outlet"),
          status: "PLACED",
        }).catch(() => {});
      }

      res.json({
        success: true,
        alreadyVerified: result.alreadyVerified,
        message: result.alreadyVerified
          ? "Payment already verified."
          : "Payment signature verified and confirmed.",
        data: {
          orderId,
          orderNumber: result.order.order_number,
          tokenNumber: result.order.token_number
            ? Number(result.order.token_number)
            : null,
          pickupToken,
          canteenName: result.order.canteen_name_snapshot,
          amount: Number(result.order.total_amount),
          currency: result.payment.currency || "INR",
          transactionRef: result.payment.transaction_ref,
          razorpayOrderId,
          razorpayPaymentId,
          paymentChannel: result.payment.payment_channel || "ONLINE",
          paidAt: result.payment.paid_at,
        },
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 400;
      res.status(status).json({
        success: false,
        error: (err as Error).message || "Payment verification failed.",
      });
    }
  }
);

// ── 5b. Record Payment Failure or User Checkout Dismissal ───────────────────
router.post(
  "/customer/payments/fail",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const parsed = failPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: "Invalid failure report payload.",
      });
      return;
    }

    const { orderId, razorpayPaymentId, reason, cancelledByUser } = parsed.data;
    const customerId = req.user!.id;

    const outcome = await withTransaction(async (conn) => {
      const [orderRows] = await conn.query<RowDataPacket[]>(
        "SELECT * FROM orders WHERE id = ? AND customer_id = ? LIMIT 1 FOR UPDATE",
        [orderId, customerId]
      );
      const order = orderRows[0];
      if (!order) {
        return { notFound: true };
      }
      // Never downgrade an already verified/paid order!
      if (order.payment_status === "PAID") {
        return { alreadyPaid: true, order };
      }

      const nextStatus = cancelledByUser ? "PENDING" : "FAILED";
      const nextReason =
        reason ||
        (cancelledByUser
          ? "Checkout cancelled before completion. Ready to retry."
          : "Payment declined or failed at Razorpay.");

      await conn.execute(
        "UPDATE orders SET payment_status = ? WHERE id = ?",
        [nextStatus, orderId]
      );
      await conn.execute(
        `UPDATE payments
         SET status = ?,
             gateway_payment_id = COALESCE(?, gateway_payment_id),
             failure_reason = ?
         WHERE order_id = ?`,
        [nextStatus, razorpayPaymentId || null, nextReason, orderId]
      );

      return { alreadyPaid: false, order, nextStatus, nextReason };
    });

    if (outcome.notFound) {
      res.status(404).json({ success: false, error: "Order not found." });
      return;
    }

    if (ioV2 && outcome.order && !outcome.alreadyPaid) {
      const payload = {
        orderId,
        canteenId: outcome.order.canteen_id,
        customerId,
        paymentStatus: outcome.nextStatus,
      };
      ioV2.to(`user:${customerId}`).emit("order:updated", payload);
      ioV2
        .to(`establishment:${outcome.order.canteen_id}`)
        .emit("order:updated", payload);
      ioV2.to("admin").emit("payment:updated", payload);
    }

    res.json({
      success: true,
      alreadyPaid: Boolean(outcome.alreadyPaid),
      message: outcome.alreadyPaid
        ? "Order payment is already confirmed."
        : outcome.nextReason,
      data: {
        orderId,
        paymentStatus: outcome.alreadyPaid ? "PAID" : outcome.nextStatus,
      },
    });
  }
);

// ── 5c. Sync / Reconcile Payment Status from Razorpay API (Network Interruption Recovery) ──
router.post(
  "/customer/payments/sync/:orderId",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const orderId = String(req.params.orderId);
    const customerId = req.user!.id;

    try {
      const syncResult = await withTransaction(async (conn) => {
        const [orderRows] = await conn.query<RowDataPacket[]>(
          "SELECT * FROM orders WHERE id = ? AND customer_id = ? LIMIT 1 FOR UPDATE",
          [orderId, customerId]
        );
        const order = orderRows[0];
        if (!order) {
          throw Object.assign(new Error("Order not found."), { statusCode: 404 });
        }

        const [payRows] = await conn.query<RowDataPacket[]>(
          "SELECT * FROM payments WHERE order_id = ? LIMIT 1 FOR UPDATE",
          [orderId]
        );
        const payment = payRows[0];

        if (order.payment_status === "PAID") {
          return {
            paid: true,
            reconciled: false,
            order,
            payment,
          };
        }

        if (!payment?.gateway_order_id) {
          return {
            paid: false,
            reconciled: false,
            order,
            payment,
            failedReason: payment?.failure_reason || null,
          };
        }

        const check = await findCapturedPaymentForGatewayOrder({
          razorpayOrderId: String(payment.gateway_order_id),
          expectedAmountInr: Number(order.total_amount),
          expectedCurrency: String(payment.currency || "INR"),
        });

        if (check.found && check.razorpayPaymentId) {
          const paidAt = new Date();
          await conn.execute(
            "UPDATE orders SET payment_status = 'PAID' WHERE id = ?",
            [orderId]
          );
          const syncTokenRes = await assignTokenForOrder(
            conn,
            orderId,
            String(order.canteen_id)
          );
          order.token_number = syncTokenRes.tokenNumber;
          await deductInventoryForOrder(conn, {
            orderId,
            orderNumber: String(order.order_number),
            canteenId: String(order.canteen_id),
            actorUserId: customerId,
          });
          await conn.execute(
            `UPDATE payments
             SET status = 'SUCCESS',
                 gateway_payment_id = ?,
                 payment_channel = ?,
                 failure_reason = NULL,
                 paid_at = ?
             WHERE id = ?`,
            [
              check.razorpayPaymentId,
              check.paymentChannel || "ONLINE",
              paidAt,
              payment.id,
            ]
          );
          return {
            paid: true,
            reconciled: true,
            order,
            payment: {
              ...payment,
              status: "SUCCESS",
              gateway_payment_id: check.razorpayPaymentId,
              payment_channel: check.paymentChannel,
              paid_at: paidAt.toISOString(),
            },
          };
        }

        return {
          paid: false,
          reconciled: false,
          order,
          payment,
          failedReason: check.failedReason || payment.failure_reason || null,
        };
      });

      if (ioV2 && syncResult.reconciled) {
        const syncPickup = formatTokenDisplay(
          syncResult.order.token_number,
          syncResult.order.order_number
        );
        const payload = {
          orderId,
          orderNumber: syncResult.order.order_number,
          tokenNumber: syncResult.order.token_number
            ? Number(syncResult.order.token_number)
            : null,
          pickupToken: syncPickup,
          canteenId: syncResult.order.canteen_id,
          customerId,
          paymentStatus: "PAID",
        };
        ioV2.to(`user:${customerId}`).emit("order:updated", payload);
        ioV2
          .to(`establishment:${syncResult.order.canteen_id}`)
          .emit("order:updated", payload);
        ioV2.to("admin").emit("payment:updated", payload);

        void dispatchOrderPushNotification({
          userId: customerId,
          orderId,
          orderNumber: String(syncResult.order.order_number),
          pickupToken: syncPickup,
          canteenName: String(syncResult.order.canteen_name_snapshot || "Outlet"),
          status: "PLACED",
        }).catch(() => {});
      }

      res.json({
        success: true,
        data: {
          orderId,
          orderNumber: syncResult.order.order_number,
          paid: syncResult.paid,
          paymentStatus: syncResult.paid ? "PAID" : syncResult.order.payment_status,
          razorpayPaymentId: syncResult.payment?.gateway_payment_id || null,
          transactionRef: syncResult.payment?.transaction_ref || null,
          paymentChannel: syncResult.payment?.payment_channel || null,
          paidAt: syncResult.payment?.paid_at || null,
          failedReason: syncResult.failedReason || null,
        },
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 400;
      res.status(status).json({
        success: false,
        error: (err as Error).message || "Could not sync payment status.",
      });
    }
  }
);

// ── 5d. Razorpay Production Webhook Verification (Raw Body HMAC + Idempotent Event Store) ──
router.post(
  "/webhooks/razorpay",
  async (req: Request, res: Response) => {
    const signature = String(req.headers["x-razorpay-signature"] || "");
    const rawBody =
      (req as Request & { rawBody?: Buffer }).rawBody ??
      Buffer.from(JSON.stringify(req.body || {}));

    const validWebhookSig = verifyWebhookRawSignature({ rawBody, signature });
    if (!validWebhookSig) {
      res.status(400).json({
        success: false,
        error: "Invalid or missing Razorpay webhook signature.",
      });
      return;
    }

    const event = String(req.body?.event || "");
    const paymentEntity = req.body?.payload?.payment?.entity;
    const refundEntity = req.body?.payload?.refund?.entity;
    const gatewayOrderId = String(
      paymentEntity?.order_id ||
        req.body?.payload?.order?.entity?.id ||
        ""
    );
    const gatewayPaymentId = String(
      paymentEntity?.id || refundEntity?.payment_id || ""
    );

    const headerEventId = String(req.headers["x-razorpay-event-id"] || "").trim();
    const fallbackEventKey = crypto
      .createHash("sha256")
      .update(`${event}:${gatewayOrderId}:${gatewayPaymentId}:${signature}`)
      .digest("hex")
      .slice(0, 48);
    const eventId = headerEventId || fallbackEventKey;

    const webhookOutcome = await withTransaction(async (conn) => {
      // Strict event deduplication
      const [existingEvent] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM payment_webhook_events WHERE event_id = ? LIMIT 1 FOR UPDATE",
        [eventId]
      );
      if (existingEvent.length > 0) {
        return { duplicate: true };
      }

      await conn.execute(
        `INSERT INTO payment_webhook_events
         (id, event_id, event_type, gateway_order_id, gateway_payment_id, payload)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          eventId,
          event,
          gatewayOrderId || null,
          gatewayPaymentId || null,
          JSON.stringify(req.body),
        ]
      );

      if (
        (event === "payment.captured" || event === "order.paid") &&
        gatewayOrderId
      ) {
        const [payRows] = await conn.query<RowDataPacket[]>(
          "SELECT * FROM payments WHERE gateway_order_id = ? LIMIT 1 FOR UPDATE",
          [gatewayOrderId]
        );
        const payRow = payRows[0];
        if (payRow && payRow.status !== "SUCCESS" && payRow.status !== "CAPTURED") {
          const expectedPaise = toPaise(payRow.amount);
          const entityAmount =
            paymentEntity?.amount !== undefined
              ? Number(paymentEntity.amount)
              : expectedPaise;
          const entityCurrency = String(
            paymentEntity?.currency || "INR"
          ).toUpperCase();

          if (entityAmount !== expectedPaise || entityCurrency !== "INR") {
            await conn.execute(
              `UPDATE payments SET status = 'FAILED', failure_reason = ? WHERE id = ?`,
              [
                `Webhook amount/currency mismatch: ${entityAmount} ${entityCurrency}`,
                payRow.id,
              ]
            );
            return {
              duplicate: false,
              orderId: payRow.order_id,
              canteenId: payRow.canteen_id,
              userId: payRow.user_id,
              paymentStatus: "FAILED",
            };
          }

          await conn.execute(
            `UPDATE payments
             SET status = 'SUCCESS',
                 gateway_payment_id = COALESCE(NULLIF(?, ''), gateway_payment_id),
                 gateway_signature = ?,
                 payment_channel = COALESCE(?, payment_channel),
                 failure_reason = NULL,
                 paid_at = COALESCE(paid_at, NOW())
             WHERE id = ?`,
            [
              gatewayPaymentId,
              signature,
              paymentEntity?.method
                ? String(paymentEntity.method).toUpperCase()
                : null,
              payRow.id,
            ]
          );
          let whOrderNumber = "";
          let whTokenNumber: number | null = null;
          let whCanteenName = "Outlet";
          if (payRow.order_id) {
            await conn.execute(
              "UPDATE orders SET payment_status = 'PAID' WHERE id = ?",
              [payRow.order_id]
            );
            if (payRow.canteen_id) {
              const tok = await assignTokenForOrder(
                conn,
                String(payRow.order_id),
                String(payRow.canteen_id)
              );
              whTokenNumber = tok.tokenNumber;
              const [whOrd] = await conn.query<RowDataPacket[]>(
                "SELECT order_number, token_number, canteen_name_snapshot FROM orders WHERE id = ? LIMIT 1",
                [payRow.order_id]
              );
              whOrderNumber = String(whOrd[0]?.order_number || "");
              if (whOrd[0]?.token_number) {
                whTokenNumber = Number(whOrd[0].token_number);
              }
              whCanteenName = String(whOrd[0]?.canteen_name_snapshot || "Outlet");
              await deductInventoryForOrder(conn, {
                orderId: String(payRow.order_id),
                orderNumber: whOrderNumber,
                canteenId: String(payRow.canteen_id),
                actorUserId: payRow.user_id ? String(payRow.user_id) : null,
              });
            }
          }
          return {
            duplicate: false,
            orderId: payRow.order_id,
            orderNumber: whOrderNumber,
            tokenNumber: whTokenNumber,
            canteenName: whCanteenName,
            canteenId: payRow.canteen_id,
            userId: payRow.user_id,
            paymentStatus: "PAID",
          };
        }
      } else if (event === "payment.failed" && gatewayOrderId) {
        const [payRows] = await conn.query<RowDataPacket[]>(
          "SELECT * FROM payments WHERE gateway_order_id = ? LIMIT 1 FOR UPDATE",
          [gatewayOrderId]
        );
        const payRow = payRows[0];
        if (payRow && payRow.status !== "SUCCESS" && payRow.status !== "CAPTURED") {
          const reason = String(
            paymentEntity?.error_description ||
              paymentEntity?.error_reason ||
              "Payment failed"
          ).slice(0, 290);
          await conn.execute(
            `UPDATE payments
             SET status = 'FAILED',
                 gateway_payment_id = COALESCE(NULLIF(?, ''), gateway_payment_id),
                 failure_reason = ?
             WHERE id = ?`,
            [gatewayPaymentId, reason, payRow.id]
          );
          if (payRow.order_id) {
            await conn.execute(
              "UPDATE orders SET payment_status = 'FAILED' WHERE id = ? AND payment_status != 'PAID'",
              [payRow.order_id]
            );
          }
          return {
            duplicate: false,
            orderId: payRow.order_id,
            canteenId: payRow.canteen_id,
            userId: payRow.user_id,
            paymentStatus: "FAILED",
          };
        }
      } else if (
        (event === "refund.processed" || event === "refund.created") &&
        gatewayPaymentId
      ) {
        const [payRows] = await conn.query<RowDataPacket[]>(
          "SELECT * FROM payments WHERE gateway_payment_id = ? LIMIT 1 FOR UPDATE",
          [gatewayPaymentId]
        );
        const payRow = payRows[0];
        if (payRow && payRow.status !== "REFUNDED") {
          await conn.execute(
            "UPDATE payments SET status = 'REFUNDED', refund_id = ? WHERE id = ?",
            [String(refundEntity?.id || ""), payRow.id]
          );
          if (payRow.order_id) {
            await conn.execute(
              "UPDATE orders SET payment_status = 'REFUNDED' WHERE id = ?",
              [payRow.order_id]
            );
          }
          return {
            duplicate: false,
            orderId: payRow.order_id,
            canteenId: payRow.canteen_id,
            userId: payRow.user_id,
            paymentStatus: "REFUNDED",
          };
        }
      }

      return { duplicate: false };
    });

    const whPickupToken =
      webhookOutcome.paymentStatus === "PAID"
        ? formatTokenDisplay(
            (webhookOutcome as { tokenNumber?: number | null }).tokenNumber,
            (webhookOutcome as { orderNumber?: string }).orderNumber
          )
        : undefined;

    if (ioV2 && !webhookOutcome.duplicate && webhookOutcome.orderId) {
      const payload = {
        orderId: webhookOutcome.orderId,
        orderNumber: (webhookOutcome as { orderNumber?: string }).orderNumber,
        tokenNumber: (webhookOutcome as { tokenNumber?: number | null }).tokenNumber,
        pickupToken: whPickupToken,
        canteenId: webhookOutcome.canteenId,
        customerId: webhookOutcome.userId,
        paymentStatus: webhookOutcome.paymentStatus,
      };
      if (webhookOutcome.userId) {
        ioV2.to(`user:${webhookOutcome.userId}`).emit("order:updated", payload);
      }
      if (webhookOutcome.canteenId) {
        ioV2
          .to(`establishment:${webhookOutcome.canteenId}`)
          .emit("order:updated", payload);
        if (webhookOutcome.paymentStatus === "PAID") {
          ioV2
            .to(`pickup:${webhookOutcome.canteenId}`)
            .emit("pickup:updated", payload);
        }
      }
      ioV2.to("admin").emit("payment:updated", payload);
    }

    if (
      !webhookOutcome.duplicate &&
      webhookOutcome.orderId &&
      webhookOutcome.userId &&
      webhookOutcome.paymentStatus === "PAID"
    ) {
      void dispatchOrderPushNotification({
        userId: String(webhookOutcome.userId),
        orderId: String(webhookOutcome.orderId),
        orderNumber: String(
          (webhookOutcome as { orderNumber?: string }).orderNumber || ""
        ),
        pickupToken: whPickupToken || "",
        canteenName: String(
          (webhookOutcome as { canteenName?: string }).canteenName || "Outlet"
        ),
        status: "PLACED",
      }).catch(() => {});
    }

    res.json({
      success: true,
      received: true,
      duplicate: Boolean(webhookOutcome.duplicate),
    });
  }
);

// ── 6. Customer Orders & Live Status Tracking ───────────────────────────────
router.get(
  "/customer/orders",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const orders = await queryRows<RowDataPacket[]>(
      `SELECT o.*,
              c.name AS current_canteen_name,
              p.id AS payment_record_id,
              p.status AS payment_gateway_status,
              p.gateway_order_id,
              p.gateway_payment_id,
              p.transaction_ref,
              p.payment_channel,
              p.failure_reason,
              p.paid_at
       FROM orders o
       LEFT JOIN canteens c ON c.id = o.canteen_id
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.customer_id = ?
       ORDER BY o.created_at DESC`,
      [req.user!.id]
    );

    for (const ord of orders) {
      const items = await queryRows<RowDataPacket[]>(
        "SELECT * FROM order_items WHERE order_id = ?",
        [ord.id]
      );
      ord.items = items;
      ord.pickup_token = formatTokenDisplay(ord.token_number, ord.order_number);
    }

    res.json({ success: true, data: orders });
  }
);

// ── 7. Digital Wallet & Financial Ledger ────────────────────────────────────
router.get(
  "/customer/wallet",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const [u] = await queryRows<RowDataPacket[]>(
      "SELECT wallet_balance FROM users WHERE id = ?",
      [req.user!.id]
    );
    const ledger = await queryRows<RowDataPacket[]>(
      "SELECT * FROM wallet_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 50",
      [req.user!.id]
    );
    const payments = await queryRows<RowDataPacket[]>(
      "SELECT * FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 50",
      [req.user!.id]
    );

    res.json({
      success: true,
      data: {
        walletBalance: Number(u?.wallet_balance || 0),
        ledger,
        payments,
      },
    });
  }
);

router.post(
  "/customer/wallet/topup",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const amount = Number(req.body?.amount || 0);
    if (!amount || amount <= 0 || amount > 25000) {
      res.status(400).json({
        success: false,
        error: "Top-up amount must be between ₹1 and ₹25,000.",
      });
      return;
    }

    const result = await withTransaction(async (conn) => {
      await conn.execute(
        "UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?",
        [amount, req.user!.id]
      );
      const [uRow] = await conn.query<RowDataPacket[]>(
        "SELECT wallet_balance FROM users WHERE id = ?",
        [req.user!.id]
      );
      const balanceAfter = Number(uRow[0]?.wallet_balance || 0);
      const refId = `TOPUP-${Date.now()}`;
      await conn.execute(
        `INSERT INTO wallet_ledger (id, user_id, entry_type, amount, balance_after, reference_id, description)
         VALUES (?, ?, 'CREDIT', ?, ?, ?, 'Wallet credit top-up')`,
        [crypto.randomUUID(), req.user!.id, amount, balanceAfter, refId]
      );
      return { balanceAfter, refId };
    });

    res.status(201).json({
      success: true,
      message: `Added ₹${amount} to your digital wallet.`,
      data: result,
    });
  }
);

// ── 8. Customer Addresses CRUD ──────────────────────────────────────────────
router.get(
  "/customer/addresses",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const rows = await queryRows<RowDataPacket[]>(
      "SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC",
      [req.user!.id]
    );
    res.json({ success: true, data: rows });
  }
);

router.post(
  "/customer/addresses",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const { label, buildingOrBlock, roomOrLandmark, notes } = req.body as {
      label?: string;
      buildingOrBlock?: string;
      roomOrLandmark?: string;
      notes?: string;
    };
    if (!label || !buildingOrBlock) {
      res.status(400).json({
        success: false,
        error: "Label and building/block are required.",
      });
      return;
    }

    const id = crypto.randomUUID();
    await execQuery(
      `INSERT INTO addresses (id, user_id, label, building_or_block, room_or_landmark, notes, is_default)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [
        id,
        req.user!.id,
        label.trim(),
        buildingOrBlock.trim(),
        roomOrLandmark || null,
        notes || null,
      ]
    );

    const [created] = await queryRows<RowDataPacket[]>(
      "SELECT * FROM addresses WHERE id = ?",
      [id]
    );
    res.status(201).json({
      success: true,
      message: "Delivery / pickup address saved.",
      data: created,
    });
  }
);

router.delete(
  "/customer/addresses/:id",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    await execQuery("DELETE FROM addresses WHERE id = ? AND user_id = ?", [
      String(req.params.id),
      req.user!.id,
    ]);
    res.json({ success: true, message: "Address removed." });
  }
);

// ── 9. Public & Customer Ratings / Reviews System ───────────────────────────
async function recalculateMenuItemRating(menuItemId: string): Promise<void> {
  const [stats] = await queryRows<RowDataPacket[]>(
    "SELECT COALESCE(AVG(rating), 0) AS avgRating, COUNT(*) AS totalReviews FROM reviews WHERE menu_item_id = ? AND status = 'VISIBLE'",
    [menuItemId]
  );
  await execQuery(
    "UPDATE menu_items SET avg_rating = ?, total_reviews = ? WHERE id = ?",
    [
      Number(stats?.avgRating || 0).toFixed(2),
      Number(stats?.totalReviews || 0),
      menuItemId,
    ]
  );
}

router.get("/public/menu/:menuItemId/reviews", async (req: Request, res: Response) => {
  const menuItemId = String(req.params.menuItemId);
  const reviews = await queryRows<RowDataPacket[]>(
    `SELECT r.id, r.target_type, r.order_id, r.menu_item_id, r.canteen_id,
            r.rating, r.comment, r.manager_reply, r.replied_at, r.created_at, r.updated_at,
            u.full_name AS customer_name
     FROM reviews r
     JOIN users u ON u.id = r.customer_id
     WHERE r.menu_item_id = ? AND r.status = 'VISIBLE'
     ORDER BY r.created_at DESC
     LIMIT 30`,
    [menuItemId]
  );
  const [stats] = await queryRows<RowDataPacket[]>(
    "SELECT COALESCE(AVG(rating), 0) AS avgRating, COUNT(*) AS totalReviews FROM reviews WHERE menu_item_id = ? AND status = 'VISIBLE'",
    [menuItemId]
  );
  res.json({
    success: true,
    data: {
      avgRating: Number(Number(stats?.avgRating || 0).toFixed(2)),
      totalReviews: Number(stats?.totalReviews || 0),
      reviews,
    },
  });
});

router.get("/public/establishments/:id/reviews", async (req: Request, res: Response) => {
  const canteenId = String(req.params.id);
  const reviews = await queryRows<RowDataPacket[]>(
    `SELECT r.id, r.target_type, r.order_id, r.menu_item_id, r.canteen_id,
            r.rating, r.comment, r.manager_reply, r.replied_at, r.created_at,
            u.full_name AS customer_name,
            mi.name AS dish_name
     FROM reviews r
     JOIN users u ON u.id = r.customer_id
     LEFT JOIN menu_items mi ON mi.id = r.menu_item_id
     WHERE r.canteen_id = ? AND r.status = 'VISIBLE'
     ORDER BY r.created_at DESC
     LIMIT 40`,
    [canteenId]
  );
  const [stats] = await queryRows<RowDataPacket[]>(
    "SELECT COALESCE(AVG(rating), 0) AS avgRating, COUNT(*) AS totalReviews FROM reviews WHERE canteen_id = ? AND status = 'VISIBLE'",
    [canteenId]
  );
  res.json({
    success: true,
    data: {
      avgRating: Number(Number(stats?.avgRating || 0).toFixed(2)),
      totalReviews: Number(stats?.totalReviews || 0),
      reviews,
    },
  });
});

router.get(
  "/customer/reviews/mine",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT r.*, mi.name AS dish_name, c.name AS canteen_name
       FROM reviews r
       LEFT JOIN menu_items mi ON mi.id = r.menu_item_id
       LEFT JOIN canteens c ON c.id = r.canteen_id
       WHERE r.customer_id = ? AND r.status != 'REMOVED'
       ORDER BY r.created_at DESC`,
      [req.user!.id]
    );
    res.json({ success: true, data: rows });
  }
);

router.post(
  "/customer/reviews",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const {
      menuItemId,
      canteenId,
      rating,
      comment,
      orderId,
      targetType: rawTargetType,
    } = req.body as {
      menuItemId?: string;
      canteenId?: string;
      rating?: number;
      comment?: string;
      orderId?: string;
      targetType?: "MENU_ITEM" | "CANTEEN";
    };

    const targetType: "MENU_ITEM" | "CANTEEN" =
      rawTargetType === "CANTEEN" ? "CANTEEN" : "MENU_ITEM";
    const r = Math.round(Number(rating));
    if (!canteenId || !r || r < 1 || r > 5 || (targetType === "MENU_ITEM" && !menuItemId)) {
      res.status(400).json({
        success: false,
        error: "canteenId, rating (1-5), and menuItemId (for dish reviews) are required.",
      });
      return;
    }

    const customerId = req.user!.id;

    // Verify customer actually completed an eligible order
    let resolvedOrderId = orderId ? String(orderId) : "";
    if (targetType === "MENU_ITEM") {
      const eligible = await queryRows<RowDataPacket[]>(
        `SELECT o.id
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         WHERE o.customer_id = ?
           AND o.canteen_id = ?
           AND o.status = 'COMPLETED'
           AND oi.menu_item_id = ?
           ${resolvedOrderId ? "AND o.id = ?" : ""}
         ORDER BY o.created_at DESC
         LIMIT 1`,
        resolvedOrderId
          ? [customerId, canteenId, menuItemId, resolvedOrderId]
          : [customerId, canteenId, menuItemId]
      );
      if (!eligible[0]) {
        res.status(403).json({
          success: false,
          error:
            "Only customers with a COMPLETED order containing this dish can submit a review.",
        });
        return;
      }
      resolvedOrderId = String(eligible[0].id);

      const dup = await queryRows<RowDataPacket[]>(
        `SELECT id FROM reviews
         WHERE customer_id = ? AND order_id = ? AND menu_item_id = ? AND target_type = 'MENU_ITEM' AND status != 'REMOVED'
         LIMIT 1`,
        [customerId, resolvedOrderId, menuItemId]
      );
      if (dup[0]) {
        res.status(409).json({
          success: false,
          error:
            "You have already reviewed this dish for this order. You can edit or delete your existing review.",
          existingReviewId: dup[0].id,
        });
        return;
      }
    } else {
      const eligible = await queryRows<RowDataPacket[]>(
        `SELECT o.id
         FROM orders o
         WHERE o.customer_id = ?
           AND o.canteen_id = ?
           AND o.status = 'COMPLETED'
           ${resolvedOrderId ? "AND o.id = ?" : ""}
         ORDER BY o.created_at DESC
         LIMIT 1`,
        resolvedOrderId ? [customerId, canteenId, resolvedOrderId] : [customerId, canteenId]
      );
      if (!eligible[0]) {
        res.status(403).json({
          success: false,
          error:
            "Only customers with a COMPLETED order at this canteen can rate the canteen experience.",
        });
        return;
      }
      resolvedOrderId = String(eligible[0].id);

      const dup = await queryRows<RowDataPacket[]>(
        `SELECT id FROM reviews
         WHERE customer_id = ? AND order_id = ? AND target_type = 'CANTEEN' AND status != 'REMOVED'
         LIMIT 1`,
        [customerId, resolvedOrderId]
      );
      if (dup[0]) {
        res.status(409).json({
          success: false,
          error:
            "You have already rated this canteen for this order. You can edit or delete your existing review.",
          existingReviewId: dup[0].id,
        });
        return;
      }
    }

    const revId = crypto.randomUUID();
    await execQuery(
      `INSERT INTO reviews (id, target_type, order_id, customer_id, canteen_id, menu_item_id, rating, comment, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'VISIBLE')`,
      [
        revId,
        targetType,
        resolvedOrderId,
        customerId,
        canteenId,
        targetType === "MENU_ITEM" ? menuItemId : null,
        r,
        comment?.trim() || null,
      ]
    );

    if (targetType === "MENU_ITEM" && menuItemId) {
      await recalculateMenuItemRating(menuItemId);
    }

    const [created] = await queryRows<RowDataPacket[]>(
      "SELECT * FROM reviews WHERE id = ?",
      [revId]
    );

    res.status(201).json({
      success: true,
      message: "Review submitted.",
      data: created,
    });
  }
);

router.put(
  "/customer/reviews/:id",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const revId = String(req.params.id);
    const { rating, comment } = req.body as {
      rating?: number;
      comment?: string;
    };
    const r = Math.round(Number(rating));
    if (!r || r < 1 || r > 5) {
      res.status(400).json({
        success: false,
        error: "Rating must be between 1 and 5.",
      });
      return;
    }

    const rows = await queryRows<RowDataPacket[]>(
      "SELECT * FROM reviews WHERE id = ? AND customer_id = ? AND status != 'REMOVED' LIMIT 1",
      [revId, req.user!.id]
    );
    const existing = rows[0];
    if (!existing) {
      res.status(404).json({ success: false, error: "Review not found." });
      return;
    }

    await execQuery(
      "UPDATE reviews SET rating = ?, comment = ? WHERE id = ? AND customer_id = ?",
      [r, comment?.trim() || null, revId, req.user!.id]
    );

    if (existing.menu_item_id) {
      await recalculateMenuItemRating(String(existing.menu_item_id));
    }

    const [updated] = await queryRows<RowDataPacket[]>(
      "SELECT * FROM reviews WHERE id = ?",
      [revId]
    );
    res.json({ success: true, message: "Review updated.", data: updated });
  }
);

router.delete(
  "/customer/reviews/:id",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const revId = String(req.params.id);
    const rows = await queryRows<RowDataPacket[]>(
      "SELECT * FROM reviews WHERE id = ? AND customer_id = ? LIMIT 1",
      [revId, req.user!.id]
    );
    const existing = rows[0];
    if (!existing) {
      res.status(404).json({ success: false, error: "Review not found." });
      return;
    }

    await execQuery("DELETE FROM reviews WHERE id = ? AND customer_id = ?", [
      revId,
      req.user!.id,
    ]);

    if (existing.menu_item_id) {
      await recalculateMenuItemRating(String(existing.menu_item_id));
    }

    res.json({ success: true, message: "Review deleted." });
  }
);

// ── 10. Grounded AI Recommendations & Role-Aware AI Assistant ───────────────
router.get(
  "/ai/recommendations",
  authenticateV2,
  async (_req: Request, res: Response) => {
    const items = await queryRows<RowDataPacket[]>(
      `SELECT mi.*, c.name AS canteen_name, mc.name AS category_name
       FROM menu_items mi
       JOIN canteens c ON c.id = mi.canteen_id
       LEFT JOIN menu_categories mc ON mc.id = mi.category_id
       WHERE mi.is_deleted = 0 AND mi.is_available = 1 AND c.status = 'ACTIVE' AND c.is_deleted = 0
       ORDER BY mi.total_orders DESC, mi.avg_rating DESC, mi.price ASC
       LIMIT 8`
    );

    res.json({
      success: true,
      data: items,
    });
  }
);

router.post("/ai/chat", authenticateV2, async (req: Request, res: Response) => {
  const message = String(req.body?.message || "").trim();
  if (!message) {
    res.status(400).json({ success: false, error: "Message is required." });
    return;
  }

  const activeItems = await queryRows<RowDataPacket[]>(
    `SELECT mi.id, mi.name, mi.price, mi.dietary_type, mi.preparation_time, c.name AS canteen_name
     FROM menu_items mi
     JOIN canteens c ON c.id = mi.canteen_id
     WHERE mi.is_deleted = 0 AND mi.is_available = 1 AND c.status = 'ACTIVE' AND c.is_deleted = 0
     ORDER BY mi.total_orders DESC, mi.price ASC LIMIT 10`
  );

  const myOrders = await queryRows<RowDataPacket[]>(
    `SELECT order_number, canteen_name_snapshot, status, total_amount
     FROM orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT 3`,
    [req.user!.id]
  );

  let reply = "";
  if (activeItems.length === 0) {
    reply =
      "No active menu items are registered in Campteen yet. Once an administrator registers an establishment and its manager adds dishes, I will recommend live items and prices here.";
  } else if (message.toLowerCase().includes("order")) {
    reply =
      myOrders.length === 0
        ? "You have no orders recorded yet."
        : "Your recent orders:\n" +
          myOrders
            .map(
              (o) =>
                `• #${o.order_number} (${o.canteen_name_snapshot}) — ${o.status} (₹${o.total_amount})`
            )
            .join("\n");
  } else {
    reply =
      "Here are live available dishes from active Campteen establishments:\n" +
      activeItems
        .slice(0, 5)
        .map(
          (i) =>
            `• ${i.name} at ${i.canteen_name} — ₹${i.price} (${i.dietary_type}, ~${i.preparation_time}m)`
        )
        .join("\n");
  }

  res.json({
    success: true,
    data: {
      response: reply,
      items: activeItems.slice(0, 4),
    },
  });
});

// ── 11. Customer Personal Spending Analytics & Monthly Budget System (Section 7) ──
router.get(
  "/customer/spending-analytics",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const customerId = req.user!.id;
    const now = new Date();
    const currentMonth = now.toISOString().slice(0, 7);
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previousMonth = `${prevDate.getFullYear()}-${String(
      prevDate.getMonth() + 1
    ).padStart(2, "0")}`;

    const requestedMonth = String(req.query.month || currentMonth).slice(0, 7);
    const startDate = req.query.startDate ? String(req.query.startDate) : null;
    const endDate = req.query.endDate ? String(req.query.endDate) : null;

    let periodWhere = "AND DATE_FORMAT(o.created_at, '%Y-%m') = ?";
    const periodParams: unknown[] = [customerId, requestedMonth];

    if (startDate && endDate) {
      periodWhere = "AND DATE(o.created_at) >= ? AND DATE(o.created_at) <= ?";
      periodParams.splice(1, 1, startDate, endDate);
    }

    // 1. Selected Period Summary (Net Spending excludes REJECTED/CANCELLED/REFUNDED; never double-counts wallet top-ups)
    const [periodSummary] = await queryRows<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS totalOrders,
         SUM(CASE WHEN o.status NOT IN ('REJECTED', 'CANCELLED') AND o.payment_status != 'REFUNDED' THEN 1 ELSE 0 END) AS activeOrCompletedOrders,
         COALESCE(SUM(CASE WHEN o.status NOT IN ('REJECTED', 'CANCELLED') AND o.payment_status != 'REFUNDED' THEN o.total_amount ELSE 0 END), 0) AS netSpent,
         COALESCE(SUM(CASE WHEN o.status NOT IN ('REJECTED', 'CANCELLED') AND o.payment_status != 'REFUNDED' THEN o.tax_amount ELSE 0 END), 0) AS totalTax,
         COALESCE(SUM(CASE WHEN o.payment_status = 'REFUNDED' OR o.status IN ('REJECTED', 'CANCELLED') THEN o.total_amount ELSE 0 END), 0) AS refundedOrCancelledAmount,
         COALESCE(AVG(CASE WHEN o.status NOT IN ('REJECTED', 'CANCELLED') AND o.payment_status != 'REFUNDED' THEN o.total_amount END), 0) AS avgOrderValue
       FROM orders o
       WHERE o.customer_id = ? ${periodWhere}`,
      periodParams
    );

    // 2. Current Month vs Previous Month Comparison
    const [monthComparison] = await queryRows<RowDataPacket[]>(
      `SELECT
         COALESCE(SUM(CASE WHEN DATE_FORMAT(created_at, '%Y-%m') = ? AND status NOT IN ('REJECTED', 'CANCELLED') AND payment_status != 'REFUNDED' THEN total_amount ELSE 0 END), 0) AS currentMonthSpent,
         COALESCE(SUM(CASE WHEN DATE_FORMAT(created_at, '%Y-%m') = ? AND status NOT IN ('REJECTED', 'CANCELLED') AND payment_status != 'REFUNDED' THEN total_amount ELSE 0 END), 0) AS previousMonthSpent,
         COALESCE(SUM(CASE WHEN status NOT IN ('REJECTED', 'CANCELLED') AND payment_status != 'REFUNDED' THEN total_amount ELSE 0 END), 0) AS allTimeSpent,
         COUNT(CASE WHEN status NOT IN ('REJECTED', 'CANCELLED') THEN 1 END) AS allTimeOrders
       FROM orders
       WHERE customer_id = ?`,
      [currentMonth, previousMonth, customerId]
    );

    // 3. Daily Spending Breakdown for selected period
    const dailyBreakdown = await queryRows<RowDataPacket[]>(
      `SELECT
         DATE_FORMAT(o.created_at, '%Y-%m-%d') AS date,
         COUNT(*) AS orders,
         COALESCE(SUM(CASE WHEN o.status NOT IN ('REJECTED', 'CANCELLED') AND o.payment_status != 'REFUNDED' THEN o.total_amount ELSE 0 END), 0) AS amount
       FROM orders o
       WHERE o.customer_id = ? ${periodWhere}
       GROUP BY DATE_FORMAT(o.created_at, '%Y-%m-%d')
       ORDER BY date ASC`,
      periodParams
    );

    // 4. Weekly Spending Breakdown (last 8 weeks)
    const weeklyBreakdown = await queryRows<RowDataPacket[]>(
      `SELECT
         DATE_FORMAT(DATE_SUB(DATE(created_at), INTERVAL WEEKDAY(created_at) DAY), '%Y-%m-%d') AS weekStart,
         COUNT(*) AS orders,
         COALESCE(SUM(CASE WHEN status NOT IN ('REJECTED', 'CANCELLED') AND payment_status != 'REFUNDED' THEN total_amount ELSE 0 END), 0) AS amount
       FROM orders
       WHERE customer_id = ?
       GROUP BY weekStart
       ORDER BY weekStart DESC
       LIMIT 8`,
      [customerId]
    );

    // 5. Monthly Spending History (last 12 months) + Historical Budgets
    const monthlyHistoryRows = await queryRows<RowDataPacket[]>(
      `SELECT
         DATE_FORMAT(o.created_at, '%Y-%m') AS monthYear,
         COUNT(*) AS orders,
         COALESCE(SUM(CASE WHEN o.status NOT IN ('REJECTED', 'CANCELLED') AND o.payment_status != 'REFUNDED' THEN o.total_amount ELSE 0 END), 0) AS spent
       FROM orders o
       WHERE o.customer_id = ?
       GROUP BY monthYear
       ORDER BY monthYear DESC
       LIMIT 12`,
      [customerId]
    );

    const userBudgets = await queryRows<RowDataPacket[]>(
      "SELECT * FROM customer_budgets WHERE user_id = ? ORDER BY month_year DESC LIMIT 12",
      [customerId]
    );
    const [userPref] = await queryRows<RowDataPacket[]>(
      "SELECT * FROM customer_preferences WHERE user_id = ? LIMIT 1",
      [customerId]
    );

    const budgetByMonth = new Map<string, RowDataPacket>();
    for (const b of userBudgets) {
      budgetByMonth.set(String(b.month_year), b);
    }

    const defaultLimit = Number(userPref?.default_monthly_budget ?? 3000);
    const defaultThreshold = Number(
      userPref?.default_alert_threshold_pct ?? 75
    );
    const defaultRestrict = Number(userPref?.restrict_spending ?? 0) === 1;
    const defaultEnabled =
      userPref !== undefined ? Number(userPref.budget_enabled) === 1 : true;

    const targetMonthBudgetRow = budgetByMonth.get(requestedMonth);
    const monthlyLimit = Number(
      targetMonthBudgetRow?.monthly_limit ?? defaultLimit
    );
    const alertThresholdPct = Number(
      targetMonthBudgetRow?.alert_threshold_pct ?? defaultThreshold
    );
    const restrictSpending =
      targetMonthBudgetRow !== undefined
        ? Number(targetMonthBudgetRow.restrict_spending) === 1
        : defaultRestrict;
    const isEnabled =
      targetMonthBudgetRow !== undefined
        ? Number(targetMonthBudgetRow.is_enabled) === 1
        : defaultEnabled;

    const selectedPeriodSpent = Number(periodSummary?.netSpent || 0);
    const remainingBudget = Number(
      Math.max(0, monthlyLimit - selectedPeriodSpent).toFixed(2)
    );
    const consumedPct =
      monthlyLimit > 0
        ? Number(((selectedPeriodSpent / monthlyLimit) * 100).toFixed(2))
        : 0;

    let alertLevel: "NORMAL" | "APPROACHING_LIMIT" | "LIMIT_REACHED" = "NORMAL";
    if (isEnabled && monthlyLimit > 0) {
      if (consumedPct >= 100) {
        alertLevel = "LIMIT_REACHED";
      } else if (consumedPct >= alertThresholdPct) {
        alertLevel = "APPROACHING_LIMIT";
      }
    }

    // 6. Most Frequently Ordered Dishes
    const topDishes = await queryRows<RowDataPacket[]>(
      `SELECT
         oi.menu_item_id AS menuItemId,
         oi.item_name_snapshot AS name,
         SUM(oi.quantity) AS totalQuantity,
         COUNT(DISTINCT oi.order_id) AS orderCount,
         COALESCE(SUM(oi.line_total), 0) AS totalSpent
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.customer_id = ?
         AND o.status NOT IN ('REJECTED', 'CANCELLED')
         AND o.payment_status != 'REFUNDED'
         ${periodWhere}
       GROUP BY oi.menu_item_id, oi.item_name_snapshot
       ORDER BY totalQuantity DESC, totalSpent DESC
       LIMIT 6`,
      periodParams
    );

    // 7. Most Frequently Visited Establishments
    const establishmentSpending = await queryRows<RowDataPacket[]>(
      `SELECT
         o.canteen_id AS canteenId,
         o.canteen_name_snapshot AS name,
         COUNT(*) AS orders,
         COALESCE(SUM(o.total_amount), 0) AS amount
       FROM orders o
       WHERE o.customer_id = ?
         AND o.status NOT IN ('REJECTED', 'CANCELLED')
         AND o.payment_status != 'REFUNDED'
         ${periodWhere}
       GROUP BY o.canteen_id, o.canteen_name_snapshot
       ORDER BY amount DESC, orders DESC`,
      periodParams
    );

    // 8. Category-Wise Spending
    const categorySpending = await queryRows<RowDataPacket[]>(
      `SELECT
         COALESCE(mc.name, 'General') AS name,
         SUM(oi.quantity) AS itemsOrdered,
         COALESCE(SUM(oi.line_total), 0) AS amount
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id
       LEFT JOIN menu_categories mc ON mc.id = mi.category_id
       WHERE o.customer_id = ?
         AND o.status NOT IN ('REJECTED', 'CANCELLED')
         AND o.payment_status != 'REFUNDED'
         ${periodWhere}
       GROUP BY COALESCE(mc.name, 'General')
       ORDER BY amount DESC`,
      periodParams
    );

    // 9. Payment-Method Breakdown
    const paymentMethodBreakdown = await queryRows<RowDataPacket[]>(
      `SELECT
         o.payment_method AS method,
         COUNT(*) AS orders,
         COALESCE(SUM(o.total_amount), 0) AS amount
       FROM orders o
       WHERE o.customer_id = ?
         AND o.status NOT IN ('REJECTED', 'CANCELLED')
         AND o.payment_status != 'REFUNDED'
         ${periodWhere}
       GROUP BY o.payment_method
       ORDER BY amount DESC`,
      periodParams
    );

    const monthlyHistory = monthlyHistoryRows.map((m) => {
      const b = budgetByMonth.get(String(m.monthYear));
      const limit = Number(b?.monthly_limit ?? defaultLimit);
      const spent = Number(m.spent || 0);
      return {
        monthYear: m.monthYear,
        orders: Number(m.orders || 0),
        spent,
        budgetLimit: limit,
        remaining: Number(Math.max(0, limit - spent).toFixed(2)),
        consumedPct:
          limit > 0 ? Number(((spent / limit) * 100).toFixed(2)) : 0,
      };
    });

    res.json({
      success: true,
      data: {
        period: {
          requestedMonth,
          currentMonth,
          previousMonth,
          startDate,
          endDate,
        },
        summary: {
          selectedPeriodSpent,
          selectedPeriodOrders: Number(
            periodSummary?.activeOrCompletedOrders || 0
          ),
          totalOrdersIncludingCancelled: Number(
            periodSummary?.totalOrders || 0
          ),
          totalTax: Number(periodSummary?.totalTax || 0),
          refundedOrCancelledAmount: Number(
            periodSummary?.refundedOrCancelledAmount || 0
          ),
          avgOrderValue: Number(
            Number(periodSummary?.avgOrderValue || 0).toFixed(2)
          ),
          currentMonthSpent: Number(monthComparison?.currentMonthSpent || 0),
          previousMonthSpent: Number(monthComparison?.previousMonthSpent || 0),
          allTimeSpent: Number(monthComparison?.allTimeSpent || 0),
          allTimeOrders: Number(monthComparison?.allTimeOrders || 0),
        },
        budget: {
          monthYear: requestedMonth,
          monthlyLimit,
          spent: selectedPeriodSpent,
          remaining: remainingBudget,
          consumedPct,
          alertThresholdPct,
          restrictSpending,
          isEnabled,
          alertLevel,
        },
        preferences: {
          dietaryType: userPref?.dietary_type || "VEG",
          spiceLevel: Number(userPref?.spice_level ?? 3),
          allergies: userPref?.allergies || "",
        },
        dailyBreakdown,
        weeklyBreakdown: [...weeklyBreakdown].reverse(),
        monthlyHistory: [...monthlyHistory].reverse(),
        topDishes,
        establishmentSpending,
        categorySpending,
        paymentMethodBreakdown,
      },
    });
  }
);

router.put(
  "/customer/budget",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const customerId = req.user!.id;
    const nowMonth = new Date().toISOString().slice(0, 7);
    const {
      monthYear = nowMonth,
      monthlyLimit,
      alertThresholdPct = 75,
      restrictSpending = false,
      isEnabled = true,
      dietaryType,
      spiceLevel,
      allergies,
    } = req.body as {
      monthYear?: string;
      monthlyLimit?: number;
      alertThresholdPct?: number;
      restrictSpending?: boolean;
      isEnabled?: boolean;
      dietaryType?: "VEG" | "NON_VEG" | "VEGAN" | "EGG";
      spiceLevel?: number | string;
      allergies?: string;
    };

    const limitNum = Number(monthlyLimit ?? 3000);
    if (Number.isNaN(limitNum) || limitNum < 0 || limitNum > 500000) {
      res.status(400).json({
        success: false,
        error: "Monthly budget limit must be between ₹0 and ₹5,00,000.",
      });
      return;
    }

    const validThresholds = [50, 75, 90, 100];
    const thresholdNum = validThresholds.includes(Number(alertThresholdPct))
      ? Number(alertThresholdPct)
      : 75;
    const cleanMonth = String(monthYear || nowMonth).slice(0, 7);

    await execQuery(
      `INSERT INTO customer_budgets
       (id, user_id, month_year, monthly_limit, alert_threshold_pct, restrict_spending, is_enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         monthly_limit = VALUES(monthly_limit),
         alert_threshold_pct = VALUES(alert_threshold_pct),
         restrict_spending = VALUES(restrict_spending),
         is_enabled = VALUES(is_enabled)`,
      [
        crypto.randomUUID(),
        customerId,
        cleanMonth,
        limitNum,
        thresholdNum,
        restrictSpending ? 1 : 0,
        isEnabled ? 1 : 0,
      ]
    );

    const spiceMap: Record<string, number> = {
      MILD: 1,
      LOW: 2,
      MEDIUM: 3,
      HIGH: 4,
      EXTRA_HOT: 5,
    };
    const parsedSpice =
      spiceLevel === undefined || spiceLevel === null
        ? null
        : typeof spiceLevel === "string" && spiceMap[spiceLevel.toUpperCase()]
          ? spiceMap[spiceLevel.toUpperCase()]
          : !Number.isNaN(Number(spiceLevel))
            ? Number(spiceLevel)
            : 3;

    await execQuery(
      `INSERT INTO customer_preferences
       (user_id, dietary_type, spice_level, allergies, default_monthly_budget, default_alert_threshold_pct, restrict_spending, budget_enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         dietary_type = COALESCE(?, dietary_type),
         spice_level = COALESCE(?, spice_level),
         allergies = COALESCE(?, allergies),
         default_monthly_budget = VALUES(default_monthly_budget),
         default_alert_threshold_pct = VALUES(default_alert_threshold_pct),
         restrict_spending = VALUES(restrict_spending),
         budget_enabled = VALUES(budget_enabled)`,
      [
        customerId,
        dietaryType || "VEG",
        parsedSpice ?? 3,
        allergies ?? null,
        limitNum,
        thresholdNum,
        restrictSpending ? 1 : 0,
        isEnabled ? 1 : 0,
        dietaryType ?? null,
        parsedSpice,
        allergies !== undefined ? allergies : null,
      ]
    );

    res.json({
      success: true,
      message: "Monthly spending limit and dining preferences saved.",
      data: {
        monthYear: cleanMonth,
        monthlyLimit: limitNum,
        alertThresholdPct: thresholdNum,
        restrictSpending: Boolean(restrictSpending),
        isEnabled: Boolean(isEnabled),
      },
    });
  }
);

// ── 12. Cross-Establishment Price Comparison (V1 Feature Migration) ─────────
router.get(
  "/public/menu/compare",
  async (req: Request, res: Response) => {
    const q = String(req.query.q || "").trim();
    const params: unknown[] = [];
    let filterSql = "";
    if (q) {
      filterSql = "AND (mi.name LIKE ? OR mc.name LIKE ?)";
      params.push(`%${q}%`, `%${q}%`);
    }

    const items = await queryRows<RowDataPacket[]>(
      `SELECT
         mi.id,
         mi.canteen_id,
         mi.category_id,
         mi.name,
         mi.description,
         mi.price,
         mi.dietary_type,
         mi.preparation_time,
         mi.stock_quantity,
         mi.is_available,
         mi.image_url,
         mi.avg_rating,
         mi.total_reviews,
         c.name AS canteen_name,
         c.location AS canteen_location,
         mc.name AS category_name
       FROM menu_items mi
       JOIN canteens c ON c.id = mi.canteen_id
       LEFT JOIN menu_categories mc ON mc.id = mi.category_id
       WHERE mi.is_deleted = 0 AND c.status = 'ACTIVE' AND c.is_deleted = 0
         ${filterSql}
       ORDER BY mi.price ASC, mi.avg_rating DESC
       LIMIT 30`,
      params
    );

    res.json({
      success: true,
      data: items,
    });
  }
);

// ── 13. Browser Web Push Notifications (Subscriptions, VAPID Key & Settings) ─
router.get("/public/push/vapid-key", async (_req: Request, res: Response) => {
  try {
    const keys = await getOrCreateVapidKeys();
    res.json({ success: true, data: { publicKey: keys.publicKey } });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: (err as Error)?.message || "Could not initialize push VAPID keys.",
    });
  }
});

router.get(
  "/customer/push/status",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const [pref] = await queryRows<RowDataPacket[]>(
      "SELECT push_notifications_enabled FROM customer_preferences WHERE user_id = ? LIMIT 1",
      [userId]
    );
    const [subCountRow] = await queryRows<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_id = ? AND is_active = 1",
      [userId]
    );
    res.json({
      success: true,
      data: {
        enabled: pref ? Number(pref.push_notifications_enabled) === 1 : true,
        activeSubscriptionsCount: Number(subCountRow?.cnt || 0),
      },
    });
  }
);

router.post(
  "/customer/push/subscribe",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const { endpoint, keys } = req.body as {
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
    };
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      res.status(400).json({
        success: false,
        error: "Valid Web Push subscription endpoint and keys are required.",
      });
      return;
    }

    await upsertPushSubscription({
      userId: req.user!.id,
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      userAgent: req.get("user-agent") || null,
    });

    await execQuery(
      `INSERT INTO customer_preferences (user_id, push_notifications_enabled)
       VALUES (?, 1)
       ON DUPLICATE KEY UPDATE push_notifications_enabled = 1`,
      [req.user!.id]
    );

    res.status(201).json({
      success: true,
      message: "Push notifications enabled for order alerts.",
    });
  }
);

router.post(
  "/customer/push/unsubscribe",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const { endpoint, disableAll } = req.body as {
      endpoint?: string;
      disableAll?: boolean;
    };
    if (endpoint) {
      await removePushSubscription(req.user!.id, endpoint);
    }
    if (disableAll) {
      await execQuery(
        "DELETE FROM push_subscriptions WHERE user_id = ?",
        [req.user!.id]
      );
      await execQuery(
        `INSERT INTO customer_preferences (user_id, push_notifications_enabled)
         VALUES (?, 0)
         ON DUPLICATE KEY UPDATE push_notifications_enabled = 0`,
        [req.user!.id]
      );
    }
    res.json({
      success: true,
      message: "Push subscription removed.",
    });
  }
);

router.patch(
  "/customer/push/preferences",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const enabled = Boolean((req.body as { enabled?: boolean })?.enabled);
    await execQuery(
      `INSERT INTO customer_preferences (user_id, push_notifications_enabled)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE push_notifications_enabled = VALUES(push_notifications_enabled)`,
      [req.user!.id, enabled ? 1 : 0]
    );
    res.json({
      success: true,
      data: { enabled },
      message: enabled
        ? "Push order alerts enabled."
        : "Push order alerts paused.",
    });
  }
);

export default router;
