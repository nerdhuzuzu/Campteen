import { Router, type Request, type Response } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import type { RowDataPacket } from "mysql2/promise";
import { execQuery, queryRows, withTransaction } from "../config/db.js";
import {
  authenticateV2,
  requireV2Role,
  verifyAccessToken,
} from "../middleware/auth.js";
import {
  checkoutAndWalletLimiter,
  supportTicketLimiter,
} from "../middleware/rateLimiters.js";
import { ioV2 } from "../sockets/index.js";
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
import {
  CartValidationError,
  clearCustomerCartTx,
  executeCartBatch,
  getCustomerCart,
} from "../services/cart.service.js";
import {
  getOrLoadAiSession,
  processAiAssistantMessage,
} from "../services/aiAssistant.service.js";
import {
  getMediaCacheEntry,
  getPublicCacheEntry,
  invalidatePublicCatalogCache,
  setMediaCacheEntry,
  setPublicCacheEntry,
} from "../services/publicCache.service.js";
import { wrapAsyncRouter } from "../utils/asyncRouter.js";

const router = wrapAsyncRouter(Router());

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
  paymentMethod: z.enum(["CASH", "WALLET"]).default("CASH"),
  addressId: z.string().optional().nullable(),
  specialInstructions: z.string().max(500).optional().nullable(),
  idempotencyKey: z.string().max(128).optional().nullable(),
});

const walletTopupSchema = z.object({
  amount: z.coerce
    .number()
    .finite("Top-up amount must be a valid number.")
    .min(1, "Top-up amount must be between ₹1 and ₹25,000.")
    .max(25000, "Top-up amount must be between ₹1 and ₹25,000."),
  idempotencyKey: z.string().trim().min(4).max(120).optional().nullable(),
});

// ── 1. Public / Customer: Browse Active Establishments (Excludes Suspended & Archived) ──
router.get("/public/establishments", async (req: Request, res: Response) => {
  const { search, type } = req.query;
  const normalizedType = type ? String(type) : "ALL";
  const normalizedSearch = search ? String(search).trim() : "";
  const cacheKey = `est:${normalizedType}:${normalizedSearch.toLowerCase()}`;

  const cached = getPublicCacheEntry<RowDataPacket[]>(cacheKey);
  if (cached) {
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
    res.setHeader("ETag", cached.etag);
    if (req.headers["if-none-match"] === cached.etag) {
      res.status(304).end();
      return;
    }
    res.json({ success: true, data: cached.value });
    return;
  }

  const params: unknown[] = [];
  let whereSql = "WHERE c.status = 'ACTIVE' AND c.is_deleted = 0";

  if (normalizedType !== "ALL") {
    whereSql += " AND c.type = ?";
    params.push(normalizedType);
  }
  if (normalizedSearch) {
    whereSql += " AND (c.name LIKE ? OR c.description LIKE ? OR c.location LIKE ?)";
    const s = `%${normalizedSearch}%`;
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
       COALESCE(mi_agg.available_items_count, 0) AS available_items_count,
       COALESCE(mi_agg.total_items_count, 0) AS total_items_count,
       COALESCE(rev_agg.avg_rating, 0) AS avg_rating,
       COALESCE(rev_agg.total_reviews, 0) AS total_reviews
     FROM canteens c
     LEFT JOIN (
       SELECT
         canteen_id,
         SUM(CASE WHEN is_available = 1 THEN 1 ELSE 0 END) AS available_items_count,
         COUNT(*) AS total_items_count
       FROM menu_items
       WHERE is_deleted = 0
       GROUP BY canteen_id
     ) mi_agg ON mi_agg.canteen_id = c.id
     LEFT JOIN (
       SELECT
         canteen_id,
         ROUND(AVG(rating), 1) AS avg_rating,
         COUNT(*) AS total_reviews
       FROM reviews
       WHERE status = 'VISIBLE'
       GROUP BY canteen_id
     ) rev_agg ON rev_agg.canteen_id = c.id
     ${whereSql}
     ORDER BY c.name ASC`,
    params
  );

  const etagSeed = crypto
    .createHash("sha1")
    .update(JSON.stringify(rows))
    .digest("hex")
    .slice(0, 12);
  const stored = setPublicCacheEntry(cacheKey, rows, etagSeed);
  res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
  res.setHeader("ETag", stored.etag);
  res.json({ success: true, data: rows });
});

// ── 2. Public / Customer: Single Establishment & Menu Catalogue ─────────────
router.get(
  "/public/establishments/:id/menu",
  async (req: Request, res: Response) => {
    const canteenId = String(req.params.id);
    const cacheKey = `menu:${canteenId}`;

    const cached = getPublicCacheEntry<{
      establishment: RowDataPacket;
      categories: RowDataPacket[];
      items: RowDataPacket[];
    }>(cacheKey);
    if (cached) {
      res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
      res.setHeader("ETag", cached.etag);
      if (req.headers["if-none-match"] === cached.etag) {
        res.status(304).end();
        return;
      }
      res.json({ success: true, data: cached.value });
      return;
    }

    const [canteenRows, categories, items] = await Promise.all([
      queryRows<RowDataPacket[]>(
        `SELECT
           id, name, type, description, logo_url, cover_image_url,
           location, opening_time, closing_time, status, crowd_level, crowd_count
         FROM canteens
         WHERE id = ? AND status = 'ACTIVE' AND is_deleted = 0
         LIMIT 1`,
        [canteenId]
      ),
      queryRows<RowDataPacket[]>(
        `SELECT id, canteen_id, name, description, sort_order
         FROM menu_categories
         WHERE canteen_id = ? AND is_active = 1
         ORDER BY sort_order ASC, name ASC`,
        [canteenId]
      ),
      queryRows<RowDataPacket[]>(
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
      ),
    ]);

    const canteen = canteenRows[0];
    if (!canteen) {
      res.status(404).json({
        success: false,
        error: "Establishment not found or currently inactive.",
      });
      return;
    }

    const payload = { establishment: canteen, categories, items };
    const etagSeed = crypto
      .createHash("sha1")
      .update(JSON.stringify(payload))
      .digest("hex")
      .slice(0, 12);
    const stored = setPublicCacheEntry(cacheKey, payload, etagSeed);
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
    res.setHeader("ETag", stored.etag);
    res.json({ success: true, data: payload });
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
  const cached = getMediaCacheEntry(imageId);
  if (cached) {
    res.setHeader("Content-Type", cached.mimeType);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("ETag", cached.etag);
    if (req.headers["if-none-match"] === cached.etag) {
      res.status(304).end();
      return;
    }
    res.send(cached.buffer);
    return;
  }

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

  const buffer = Buffer.isBuffer(img.image_data)
    ? img.image_data
    : Buffer.from(img.image_data);
  const mimeType = String(img.mime_type || "image/jpeg");
  const etag = `"media-${crypto
    .createHash("sha1")
    .update(buffer)
    .digest("hex")
    .slice(0, 16)}"`;
  setMediaCacheEntry(imageId, mimeType, buffer, etag);

  res.setHeader("Content-Type", mimeType);
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.setHeader("ETag", etag);
  if (req.headers["if-none-match"] === etag) {
    res.status(304).end();
    return;
  }
  res.send(buffer);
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
         AND (o.payment_method IN ('CASH', 'WALLET') OR o.payment_status = 'PAID')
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

const supportTicketSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Please enter your name (at least 2 characters).")
    .max(120, "Name cannot exceed 120 characters."),
  email: z
    .string()
    .trim()
    .email("Please enter a valid email address for support replies.")
    .max(191),
  category: z.enum([
    "ORDER_ISSUE",
    "PAYMENT_WALLET",
    "CANCELLED_REJECTED",
    "ACCOUNT_OTP",
    "GENERAL_FEEDBACK",
  ]),
  orderNumber: z.string().trim().max(64).optional().nullable(),
  message: z
    .string()
    .trim()
    .min(10, "Please describe your issue in at least 10 characters.")
    .max(2000, "Support message cannot exceed 2000 characters."),
});

// ── 3c. Public Configured Support Contact Information ──
router.get("/public/support-info", (_req: Request, res: Response) => {
  const configuredEmail = (
    process.env.SUPPORT_EMAIL ||
    process.env.SMTP_USER ||
    ""
  ).trim();
  const supportEmail = configuredEmail || "campteen.zeal@gmail.com";
  res.json({
    success: true,
    data: {
      supportEmail,
      emailConfigured: Boolean(configuredEmail),
      supportPhone: null,
      categories: [
        { id: "ORDER_ISSUE", label: "Order & Counter Pickup Issue" },
        { id: "PAYMENT_WALLET", label: "Wallet Balance & Payment Ledger" },
        { id: "CANCELLED_REJECTED", label: "Cancelled or Rejected Order" },
        { id: "ACCOUNT_OTP", label: "Account, Login & Email OTP" },
        { id: "GENERAL_FEEDBACK", label: "General Question or Feedback" },
      ],
    },
  });
});

// ── 3d. Public Customer Care Ticket Submission (Persisted in MySQL) ──
router.post(
  "/public/support",
  supportTicketLimiter,
  async (req: Request, res: Response) => {
    const parsed = supportTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error:
          parsed.error.issues[0]?.message ||
          "Please review the support form fields.",
      });
      return;
    }

    let authenticatedUserId: string | null = null;
    try {
      const cookieToken = req.cookies?.v2_token as string | undefined;
      const headerAuth = req.headers.authorization;
      const bearerToken =
        headerAuth && headerAuth.startsWith("Bearer ")
          ? headerAuth.slice(7)
          : undefined;
      const token = cookieToken || bearerToken;
      if (token) {
        const decoded = verifyAccessToken(token);
        const userRows = await queryRows<RowDataPacket[]>(
          "SELECT id FROM users WHERE id = ? LIMIT 1",
          [decoded.id]
        );
        if (userRows[0]?.id) {
          authenticatedUserId = String(userRows[0].id);
        }
      }
    } catch {
      authenticatedUserId = null;
    }

    const ticketId = crypto.randomUUID();
    const ticketNumber = `SUP-${crypto
      .randomBytes(4)
      .toString("hex")
      .toUpperCase()}`;
    const cleanOrderNumber =
      parsed.data.orderNumber && parsed.data.orderNumber.trim().length > 0
        ? parsed.data.orderNumber.trim().slice(0, 64)
        : null;

    await execQuery(
      `INSERT INTO support_tickets
         (id, ticket_number, user_id, full_name, email, category, order_number, message, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
      [
        ticketId,
        ticketNumber,
        authenticatedUserId,
        parsed.data.fullName,
        parsed.data.email.toLowerCase(),
        parsed.data.category,
        cleanOrderNumber,
        parsed.data.message,
      ]
    );

    res.status(201).json({
      success: true,
      data: {
        id: ticketId,
        ticketNumber,
        category: parsed.data.category,
        orderNumber: cleanOrderNumber,
        status: "OPEN",
        createdAt: new Date().toISOString(),
      },
      message: `Support ticket ${ticketNumber} has been recorded.`,
    });
  }
);

// ── 4. Customer: Transactional Order Checkout (Server-Side Pricing & Snapshots) ──
router.post(
  "/customer/orders",
  checkoutAndWalletLimiter,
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

      const rawData = parsed.data;
      // Consolidate duplicate menuItemId entries upfront so stock & totals are deterministic
      const mergedItemsMap = new Map<string, number>();
      for (const item of rawData.items) {
        const nextQty = (mergedItemsMap.get(item.menuItemId) || 0) + item.quantity;
        if (nextQty > 30) {
          res.status(400).json({
            success: false,
            error: "Maximum quantity per dish in a single order is 30.",
          });
          return;
        }
        mergedItemsMap.set(item.menuItemId, nextQty);
      }
      const d = {
        ...rawData,
        items: Array.from(mergedItemsMap.entries()).map(([menuItemId, quantity]) => ({
          menuItemId,
          quantity,
        })),
      };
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
              transactionRef: pay?.transaction_ref || null,
              paymentRecordId: pay?.id || null,
              currency: pay?.currency || "INR",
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
        const requestedIds = d.items.map((item) => item.menuItemId);
        if (requestedIds.length > 0) {
          const placeholders = requestedIds.map(() => "?").join(",");
          const priceRows = await queryRows<RowDataPacket[]>(
            `SELECT id, price FROM menu_items WHERE id IN (${placeholders}) AND canteen_id = ? AND is_deleted = 0`,
            [...requestedIds, canteen.id]
          );
          const priceMap = new Map(
            priceRows.map((row) => [String(row.id), Number(row.price)])
          );
          for (const reqItem of d.items) {
            const p = priceMap.get(reqItem.menuItemId);
            if (p !== undefined) {
              projectedSubtotal += p * reqItem.quantity;
            }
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

        const taxAmount = 0;
        const totalAmount = Number(subtotal.toFixed(2));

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

        await clearCustomerCartTx(conn, customerId);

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
          invalidatePublicCatalogCache(canteen.id);
        }
      } else if (createdResult.menuAvailabilityChanged) {
        invalidatePublicCatalogCache(canteen.id);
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
        message: `Order ${createdResult.orderNumber} placed successfully.`,
        data: {
          ...orderRecord,
          pickupToken: pickupTokenDisplay,
          items: orderItems,
          currency: "INR",
          transactionRef: createdResult.transactionRef,
          paymentRecordId: createdResult.paymentRecordId,
          discountAmount: 0,
        },
      });
    } catch (err) {
      const mysqlCode = (err as { code?: string })?.code;
      const idemKey = (req.body as { idempotencyKey?: string })?.idempotencyKey;
      if (mysqlCode === "ER_DUP_ENTRY" && idemKey && req.user?.id) {
        const existing = await queryRows<RowDataPacket[]>(
          "SELECT * FROM orders WHERE idempotency_key = ? AND customer_id = ? LIMIT 1",
          [idemKey, req.user.id]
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
              pickupToken: formatTokenDisplay(
                existing[0].token_number,
                existing[0].order_number
              ),
              items,
              transactionRef: pay?.transaction_ref || null,
              paymentRecordId: pay?.id || null,
              currency: pay?.currency || "INR",
              discountAmount: 0,
            },
          });
          return;
        }
      }
      res.status(400).json({
        success: false,
        error: (err as Error).message || "Checkout failed.",
      });
    }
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

    const itemsByOrderId = new Map<string, RowDataPacket[]>();
    if (orders.length > 0) {
      const orderIds = orders.map((o) => String(o.id));
      const placeholders = orderIds.map(() => "?").join(",");
      const allItems = await queryRows<RowDataPacket[]>(
        `SELECT * FROM order_items WHERE order_id IN (${placeholders})`,
        orderIds
      );
      for (const item of allItems) {
        const key = String(item.order_id);
        const bucket = itemsByOrderId.get(key) || [];
        bucket.push(item);
        itemsByOrderId.set(key, bucket);
      }
    }

    for (const ord of orders) {
      ord.items = itemsByOrderId.get(String(ord.id)) || [];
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
  checkoutAndWalletLimiter,
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const parsed = walletTopupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error:
          parsed.error.issues[0]?.message ||
          "Top-up amount must be between ₹1 and ₹25,000.",
      });
      return;
    }

    const amount = Number(parsed.data.amount.toFixed(2));
    const idemKey = parsed.data.idempotencyKey || null;
    const customerId = req.user!.id;

    try {
      const result = await withTransaction(async (conn) => {
        // Acquire row-level exclusive lock on user wallet first to prevent race conditions
        const [uRow] = await conn.query<RowDataPacket[]>(
          "SELECT wallet_balance FROM users WHERE id = ? FOR UPDATE",
          [customerId]
        );
        if (!uRow[0]) {
          throw new Error("Customer account not found.");
        }

        if (idemKey) {
          const canonicalRef = `TOPUP-${idemKey}`;
          const [existingLedger] = await conn.query<RowDataPacket[]>(
            "SELECT balance_after, reference_id FROM wallet_ledger WHERE user_id = ? AND reference_id = ? LIMIT 1",
            [customerId, canonicalRef]
          );
          if (existingLedger.length > 0) {
            return {
              balanceAfter: Number(existingLedger[0].balance_after),
              refId: String(existingLedger[0].reference_id),
              deduplicated: true,
            };
          }
        }

        const currentBalance = Number(uRow[0].wallet_balance || 0);
        const balanceAfter = Number((currentBalance + amount).toFixed(2));
        const refId = idemKey
          ? `TOPUP-${idemKey}`
          : `TOPUP-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

        await conn.execute(
          "UPDATE users SET wallet_balance = ? WHERE id = ?",
          [balanceAfter, customerId]
        );
        await conn.execute(
          `INSERT INTO wallet_ledger (id, user_id, entry_type, amount, balance_after, reference_id, description)
           VALUES (?, ?, 'CREDIT', ?, ?, ?, 'Wallet credit top-up')`,
          [crypto.randomUUID(), customerId, amount, balanceAfter, refId]
        );
        return { balanceAfter, refId, deduplicated: false };
      });

      res.status(result.deduplicated ? 200 : 201).json({
        success: true,
        message: result.deduplicated
          ? "Duplicate top-up request safely ignored."
          : `Added ₹${amount} to your digital wallet.`,
        data: result,
      });
    } catch (err) {
      res.status(400).json({
        success: false,
        error: (err as Error).message || "Wallet top-up failed.",
      });
    }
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
    invalidatePublicCatalogCache(canteenId);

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
    invalidatePublicCatalogCache(String(existing.canteen_id));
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
    invalidatePublicCatalogCache(String(existing.canteen_id));

    res.json({ success: true, message: "Review deleted." });
  }
);

// ── 10. Unified Transactional Customer Cart & Intelligent AI Assistant ────────
const batchCartSchema = z.object({
  operations: z
    .array(
      z.object({
        action: z.enum(["ADD", "SET_QTY", "REMOVE", "CLEAR"]),
        menuItemId: z.string().min(1).optional(),
        quantity: z.coerce.number().int().min(0).max(30).optional(),
      })
    )
    .min(1, "At least one cart operation is required."),
  replaceOnCanteenSwitch: z.boolean().optional().default(false),
  idempotencyKey: z.string().trim().min(4).max(128).optional().nullable(),
});

router.get(
  "/customer/cart",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const cart = await getCustomerCart(req.user!.id);
    res.json({ success: true, data: cart });
  }
);

router.post(
  "/customer/cart/batch",
  checkoutAndWalletLimiter,
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const parsed = batchCartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: "Invalid cart batch payload.",
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const result = await executeCartBatch({
        userId: req.user!.id,
        operations: parsed.data.operations,
        replaceOnCanteenSwitch: parsed.data.replaceOnCanteenSwitch,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      res.json({
        success: true,
        message: result.deduplicated
          ? "Cart already synchronized for this request."
          : "Cart updated successfully.",
        data: result,
      });
    } catch (err) {
      if (err instanceof CartValidationError) {
        res.status(err.statusCode).json({
          success: false,
          error: err.message,
          code: err.code,
          details: err.details,
        });
        return;
      }
      res.status(500).json({
        success: false,
        error: (err as Error).message || "Cart update failed.",
      });
    }
  }
);

router.delete(
  "/customer/cart",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const result = await executeCartBatch({
      userId: req.user!.id,
      operations: [{ action: "CLEAR" }],
    });
    res.json({
      success: true,
      message: "Cart cleared.",
      data: result.cart,
    });
  }
);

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

router.get(
  "/ai/session",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const sessionKey = String(req.query.sessionKey || "default");
    const session = await getOrLoadAiSession(req.user!.id, sessionKey);
    const cart = await getCustomerCart(req.user!.id);
    res.json({
      success: true,
      data: {
        sessionKey,
        selectedCanteenId: session.selectedCanteenId,
        messages: session.messages,
        cart,
      },
    });
  }
);

router.delete(
  "/ai/session",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const sessionKey = String(req.query.sessionKey || "default");
    await execQuery(
      `UPDATE ai_conversation_sessions
       SET recommended_item_ids = '[]', last_discussed_item_id = NULL, messages_json = '[]'
       WHERE user_id = ? AND session_key = ?`,
      [req.user!.id, sessionKey]
    );
    res.json({ success: true, message: "Assistant conversation cleared." });
  }
);

const aiChatSchema = z.object({
  message: z.string().trim().min(1, "Message is required.").max(600),
  selectedCanteenId: z.string().optional().nullable(),
  sessionKey: z.string().max(100).optional(),
  idempotencyKey: z.string().max(128).optional().nullable(),
});

router.post(
  "/ai/chat",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const parsed = aiChatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || "Message is required.",
      });
      return;
    }

    try {
      const reply = await processAiAssistantMessage({
        userId: req.user!.id,
        message: parsed.data.message,
        selectedCanteenId: parsed.data.selectedCanteenId,
        sessionKey: parsed.data.sessionKey,
        idempotencyKey: parsed.data.idempotencyKey,
      });

      res.json({
        success: true,
        data: reply,
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        error: (err as Error).message || "AI assistant request failed.",
      });
    }
  }
);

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

// ── 12. Cross-Establishment Price Comparison ─────────────────────────────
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

router.get(
  "/customer/support/tickets",
  authenticateV2,
  requireV2Role("CUSTOMER"),
  async (req: Request, res: Response) => {
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT id, ticket_number, category, order_number, message, status, created_at
       FROM support_tickets
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 20`,
      [req.user!.id]
    );
    res.json({
      success: true,
      data: rows,
    });
  }
);

export default router;
