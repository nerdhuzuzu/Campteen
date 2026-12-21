import crypto from "node:crypto";
import { createRequire } from "node:module";
import type WebPushType from "web-push";
import type { RowDataPacket } from "mysql2/promise";
import { execQuery, queryRows } from "../config/db.js";

const require = createRequire(import.meta.url);
const webpush = require("web-push") as typeof WebPushType;

export interface PushKeysRecord {
  publicKey: string;
  privateKey: string;
}

export type PushSendFn = (
  subscription: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  },
  payload: string
) => Promise<unknown>;

let cachedVapid: PushKeysRecord | null = null;
let customPushSender: PushSendFn | null = null;

export function setCustomPushSenderForTest(fn: PushSendFn | null): void {
  customPushSender = fn;
}

/**
 * Loads VAPID keys from environment variables or persistent `system_settings`,
 * generating & storing a keypair once if none exists yet.
 */
export async function getOrCreateVapidKeys(): Promise<PushKeysRecord> {
  const envPub = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  if (envPub && envPriv) {
    cachedVapid = { publicKey: envPub, privateKey: envPriv };
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || "mailto:support@campteen.com",
      envPub,
      envPriv
    );
    return cachedVapid;
  }

  if (cachedVapid) {
    return cachedVapid;
  }

  const rows = await queryRows<RowDataPacket[]>(
    `SELECT setting_key, setting_value
     FROM system_settings
     WHERE setting_key IN ('vapid_public_key', 'vapid_private_key')`
  );
  const map = new Map<string, string>();
  for (const r of rows) {
    map.set(String(r.setting_key), String(r.setting_value));
  }

  let publicKey = map.get("vapid_public_key");
  let privateKey = map.get("vapid_private_key");

  if (!publicKey || !privateKey) {
    const generated = webpush.generateVAPIDKeys();
    publicKey = String(generated.publicKey);
    privateKey = String(generated.privateKey);
    await execQuery(
      `INSERT IGNORE INTO system_settings (setting_key, setting_value)
       VALUES ('vapid_public_key', ?), ('vapid_private_key', ?)`,
      [publicKey, privateKey]
    );
  }

  const resolvedKeys: PushKeysRecord = {
    publicKey: String(publicKey),
    privateKey: String(privateKey),
  };
  cachedVapid = resolvedKeys;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:support@campteen.com",
    resolvedKeys.publicKey,
    resolvedKeys.privateKey
  );
  return resolvedKeys;
}

export function hashEndpoint(endpoint: string): string {
  return crypto.createHash("sha256").update(endpoint).digest("hex");
}

export async function upsertPushSubscription(params: {
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
}): Promise<void> {
  const endpointHash = hashEndpoint(params.endpoint);
  await execQuery(
    `INSERT INTO push_subscriptions
     (id, user_id, endpoint, endpoint_hash, p256dh, auth, user_agent, is_active, last_error)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, NULL)
     ON DUPLICATE KEY UPDATE
       user_id = VALUES(user_id),
       endpoint = VALUES(endpoint),
       p256dh = VALUES(p256dh),
       auth = VALUES(auth),
       user_agent = VALUES(user_agent),
       is_active = 1,
       last_error = NULL`,
    [
      crypto.randomUUID(),
      params.userId,
      params.endpoint,
      endpointHash,
      params.p256dh,
      params.auth,
      params.userAgent ? params.userAgent.slice(0, 250) : null,
    ]
  );
}

export async function removePushSubscription(
  userId: string,
  endpoint: string
): Promise<void> {
  await execQuery(
    "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint_hash = ?",
    [userId, hashEndpoint(endpoint)]
  );
}

function buildOrderPushCopy(params: {
  status: string;
  orderNumber: string;
  pickupToken: string;
  canteenName: string;
  rejectionReason?: string | null;
}): { title: string; body: string } {
  const tokenLabel = `#${params.pickupToken}`;
  switch (params.status) {
    case "PLACED":
      return {
        title: `Order Confirmed · Token ${tokenLabel}`,
        body: `Your order at ${params.canteenName} has been placed.`,
      };
    case "ACCEPTED":
      return {
        title: `Order Accepted · Token ${tokenLabel}`,
        body: `${params.canteenName} accepted your order and queued it for preparation.`,
      };
    case "PREPARING":
      return {
        title: `Preparing Your Food · Token ${tokenLabel}`,
        body: `${params.canteenName} kitchen has started preparing your meal.`,
      };
    case "READY":
      return {
        title: `Ready for Pickup · Token ${tokenLabel}`,
        body: `Collect your order from ${params.canteenName} counter by showing Token ${tokenLabel}.`,
      };
    case "COMPLETED":
      return {
        title: `Order Completed · Token ${tokenLabel}`,
        body: `Thanks for dining with Campteen at ${params.canteenName}. Rate your meal anytime!`,
      };
    case "CANCELLED":
    case "REJECTED":
      return {
        title: `Order ${params.status === "REJECTED" ? "Declined" : "Cancelled"} · Token ${tokenLabel}`,
        body: params.rejectionReason
          ? `${params.canteenName}: ${params.rejectionReason}`
          : `Your order at ${params.canteenName} was ${params.status.toLowerCase()}.`,
      };
    default:
      return {
        title: `Order Update · Token ${tokenLabel}`,
        body: `Status updated to ${params.status} at ${params.canteenName}.`,
      };
  }
}

/**
 * Sends a Web Push notification for an order lifecycle event cleanly:
 * - Respects customer push preference.
 * - Prevents duplicates via `push_notification_logs` unique key `(order_id, event_status, user_id)`.
 * - Removes expired/invalid (`404`/`410`) push subscriptions automatically.
 */
export async function dispatchOrderPushNotification(params: {
  userId: string;
  orderId: string;
  orderNumber: string;
  pickupToken: string;
  canteenName: string;
  status: string;
  rejectionReason?: string | null;
}): Promise<{
  skippedDisabled?: boolean;
  skippedDuplicate?: boolean;
  sentCount: number;
  removedCount: number;
}> {
  const prefRows = await queryRows<RowDataPacket[]>(
    "SELECT push_notifications_enabled FROM customer_preferences WHERE user_id = ? LIMIT 1",
    [params.userId]
  );
  if (
    prefRows[0] &&
    Number(prefRows[0].push_notifications_enabled) === 0
  ) {
    return { skippedDisabled: true, sentCount: 0, removedCount: 0 };
  }

  const subs = await queryRows<RowDataPacket[]>(
    "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ? AND is_active = 1",
    [params.userId]
  );
  if (subs.length === 0) {
    return { sentCount: 0, removedCount: 0 };
  }

  // Deduplication guard: never push twice for the same (orderId, status, userId)
  try {
    await execQuery(
      `INSERT INTO push_notification_logs (id, user_id, order_id, event_status)
       VALUES (?, ?, ?, ?)`,
      [crypto.randomUUID(), params.userId, params.orderId, params.status]
    );
  } catch (err) {
    if ((err as { code?: string })?.code === "ER_DUP_ENTRY") {
      return { skippedDuplicate: true, sentCount: 0, removedCount: 0 };
    }
    throw err;
  }

  await getOrCreateVapidKeys();
  const copy = buildOrderPushCopy(params);
  const payloadStr = JSON.stringify({
    title: copy.title,
    body: copy.body,
    tag: `campteen-order-${params.orderId}`,
    orderId: params.orderId,
    status: params.status,
    url: "/customer/dashboard?tab=orders",
  });

  let sentCount = 0;
  let removedCount = 0;

  for (const sub of subs) {
    const subscriptionObj = {
      endpoint: String(sub.endpoint),
      keys: {
        p256dh: String(sub.p256dh),
        auth: String(sub.auth),
      },
    };
    try {
      if (customPushSender) {
        await customPushSender(subscriptionObj, payloadStr);
      } else {
        await webpush.sendNotification(subscriptionObj, payloadStr);
      }
      sentCount++;
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await execQuery("DELETE FROM push_subscriptions WHERE id = ?", [sub.id]);
        removedCount++;
      } else {
        await execQuery(
          "UPDATE push_subscriptions SET last_error = ? WHERE id = ?",
          [String((err as Error)?.message || "Push send failed").slice(0, 250), sub.id]
        );
      }
    }
  }

  return { sentCount, removedCount };
}
