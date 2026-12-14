import crypto from "node:crypto";
import Razorpay from "razorpay";

export interface RazorpayClientLike {
  orders: {
    create: (params: {
      amount: number;
      currency: string;
      receipt?: string;
      notes?: Record<string, string | number>;
      payment_capture?: boolean | 0 | 1;
    }) => Promise<{
      id: string;
      amount: number | string;
      currency: string;
      receipt?: string;
      status: string;
    }>;
    fetchPayments: (orderId: string) => Promise<{
      items?: Array<{
        id: string;
        order_id: string;
        amount: number | string;
        currency: string;
        status: string;
        method?: string;
        error_description?: string | null;
        captured?: boolean;
      }>;
    }>;
  };
  payments: {
    fetch: (paymentId: string) => Promise<{
      id: string;
      order_id: string;
      amount: number | string;
      currency: string;
      status: string;
      method?: string;
      error_description?: string | null;
      captured?: boolean;
    }>;
    capture: (
      paymentId: string,
      amount: number,
      currency: string
    ) => Promise<{
      id: string;
      status: string;
      amount: number | string;
      currency: string;
      method?: string;
    }>;
    refund: (
      paymentId: string,
      params?: { amount?: number; notes?: Record<string, string> }
    ) => Promise<{
      id: string;
      status?: string;
      amount?: number;
    }>;
  };
}

let testRazorpayClient: RazorpayClientLike | null = null;
let cachedKeySignature = "";
let cachedClient: RazorpayClientLike | null = null;

export function setTestRazorpayClient(client: RazorpayClientLike | null): void {
  testRazorpayClient = client;
}

export function getRazorpayConfig() {
  const keyId = (process.env.RAZORPAY_KEY_ID || "").trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
  const webhookSecret = (
    process.env.RAZORPAY_WEBHOOK_SECRET ||
    process.env.RAZORPAY_KEY_SECRET ||
    ""
  ).trim();

  const isConfigured = Boolean(keyId && keySecret) || Boolean(testRazorpayClient);
  const mode: "TEST" | "LIVE" | "UNCONFIGURED" = keyId.startsWith("rzp_live_")
    ? "LIVE"
    : keyId.startsWith("rzp_test_") || Boolean(testRazorpayClient)
      ? "TEST"
      : isConfigured
        ? "TEST"
        : "UNCONFIGURED";

  return {
    keyId,
    keySecret,
    webhookSecret,
    isConfigured,
    mode,
    hasExplicitWebhookSecret: Boolean(
      (process.env.RAZORPAY_WEBHOOK_SECRET || "").trim()
    ),
  };
}

export function getPublicRazorpayStatus() {
  const cfg = getRazorpayConfig();
  return {
    razorpayEnabled: cfg.isConfigured,
    keyId: cfg.keyId || null,
    mode: cfg.mode,
    currency: "INR",
    webhookSecretConfigured: Boolean(cfg.webhookSecret),
    explicitWebhookSecretConfigured: cfg.hasExplicitWebhookSecret,
  };
}

export function getRazorpayClient(): RazorpayClientLike {
  if (testRazorpayClient) {
    return testRazorpayClient;
  }

  const { keyId, keySecret, isConfigured } = getRazorpayConfig();
  if (!isConfigured || !keyId || !keySecret) {
    throw new Error(
      "Razorpay payment gateway is not configured on the backend (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET missing)."
    );
  }

  const sig = `${keyId}:${keySecret.length}`;
  if (!cachedClient || cachedKeySignature !== sig) {
    cachedClient = new Razorpay({
      key_id: keyId,
      key_secret: keySecret,
    }) as unknown as RazorpayClientLike;
    cachedKeySignature = sig;
  }
  return cachedClient;
}

export function toPaise(amountInr: number | string): number {
  return Math.round(Number(amountInr) * 100);
}

function extractRazorpayErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  const sdkErr = err as {
    statusCode?: number;
    error?: { description?: string; reason?: string; code?: string };
  };
  const desc = sdkErr?.error?.description || sdkErr?.error?.reason;
  if (sdkErr?.statusCode === 401 || desc === "Authentication failed") {
    return "Razorpay gateway authentication failed. Replace placeholder keys with your real Test Mode RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env.";
  }
  if (desc) {
    return `Razorpay gateway error: ${desc}`;
  }
  return "Razorpay gateway request failed.";
}

export async function createGatewayOrder(params: {
  amountInr: number;
  receipt: string;
  notes?: Record<string, string | number>;
}) {
  const amountPaise = toPaise(params.amountInr);
  if (!Number.isFinite(amountPaise) || amountPaise < 100) {
    throw new Error("Razorpay payable amount must be at least ₹1.00.");
  }

  const client = getRazorpayClient();
  let order;
  try {
    order = await client.orders.create({
      amount: amountPaise,
      currency: "INR",
      receipt: String(params.receipt).slice(0, 40),
      notes: params.notes,
      payment_capture: 1,
    });
  } catch (err) {
    throw new Error(extractRazorpayErrorMessage(err));
  }

  return {
    razorpayOrderId: String(order.id),
    amountPaise: Number(order.amount),
    currency: String(order.currency || "INR").toUpperCase(),
    receipt: order.receipt || String(params.receipt).slice(0, 40),
    status: String(order.status || "created"),
  };
}

function timingSafeHexCompare(expectedHex: string, actualHex: string): boolean {
  const cleanExpected = expectedHex.trim().toLowerCase();
  const cleanActual = actualHex.trim().toLowerCase();
  if (!cleanExpected || cleanExpected.length !== cleanActual.length) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(
      Buffer.from(cleanExpected, "hex"),
      Buffer.from(cleanActual, "hex")
    );
  } catch {
    return false;
  }
}

export function verifyCheckoutSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): boolean {
  const { keySecret } = getRazorpayConfig();
  if (!keySecret) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(`${params.razorpayOrderId}|${params.razorpayPaymentId}`)
    .digest("hex");

  return timingSafeHexCompare(expected, params.razorpaySignature);
}

export function verifyWebhookRawSignature(params: {
  rawBody: Buffer | string;
  signature: string;
}): boolean {
  const { webhookSecret } = getRazorpayConfig();
  if (!webhookSecret || !params.signature) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(params.rawBody)
    .digest("hex");

  return timingSafeHexCompare(expected, params.signature);
}

export async function verifyAndCaptureGatewayPayment(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  expectedAmountInr: number;
  expectedCurrency?: string;
}): Promise<{
  verified: boolean;
  reason?: string;
  paymentChannel: string | null;
  status: string;
}> {
  const expectedPaise = toPaise(params.expectedAmountInr);
  const expectedCurrency = (params.expectedCurrency || "INR").toUpperCase();

  const client = getRazorpayClient();
  let payment;
  try {
    payment = await client.payments.fetch(params.razorpayPaymentId);
  } catch (err) {
    throw new Error(extractRazorpayErrorMessage(err));
  }

  if (!payment || String(payment.order_id) !== params.razorpayOrderId) {
    return {
      verified: false,
      reason: "Razorpay payment does not belong to the expected order ID.",
      paymentChannel: null,
      status: payment?.status || "unknown",
    };
  }

  if (String(payment.currency || "").toUpperCase() !== expectedCurrency) {
    return {
      verified: false,
      reason: `Payment currency mismatch: expected ${expectedCurrency}, got ${payment.currency}.`,
      paymentChannel: payment.method || null,
      status: payment.status,
    };
  }

  if (Number(payment.amount) !== expectedPaise) {
    return {
      verified: false,
      reason: `Payment amount mismatch: expected ${expectedPaise} paise, received ${payment.amount} paise.`,
      paymentChannel: payment.method || null,
      status: payment.status,
    };
  }

  let finalStatus = String(payment.status || "");
  if (finalStatus === "authorized") {
    const captured = await client.payments.capture(
      params.razorpayPaymentId,
      expectedPaise,
      expectedCurrency
    );
    finalStatus = String(captured.status || "captured");
  }

  if (finalStatus !== "captured") {
    return {
      verified: false,
      reason:
        payment.error_description ||
        `Razorpay payment status is "${finalStatus}", not captured.`,
      paymentChannel: payment.method || null,
      status: finalStatus,
    };
  }

  return {
    verified: true,
    paymentChannel: payment.method ? String(payment.method).toUpperCase() : "ONLINE",
    status: finalStatus,
  };
}

export async function findCapturedPaymentForGatewayOrder(params: {
  razorpayOrderId: string;
  expectedAmountInr: number;
  expectedCurrency?: string;
}): Promise<{
  found: boolean;
  razorpayPaymentId?: string;
  paymentChannel?: string | null;
  failedReason?: string | null;
}> {
  const expectedPaise = toPaise(params.expectedAmountInr);
  const expectedCurrency = (params.expectedCurrency || "INR").toUpperCase();
  const client = getRazorpayClient();
  let resp;
  try {
    resp = await client.orders.fetchPayments(params.razorpayOrderId);
  } catch (err) {
    throw new Error(extractRazorpayErrorMessage(err));
  }
  const items = resp?.items || [];

  const captured = items.find(
    (item) =>
      (item.status === "captured" || item.status === "authorized") &&
      Number(item.amount) === expectedPaise &&
      String(item.currency || "INR").toUpperCase() === expectedCurrency
  );

  if (captured) {
    if (captured.status === "authorized") {
      await client.payments.capture(captured.id, expectedPaise, expectedCurrency);
    }
    return {
      found: true,
      razorpayPaymentId: captured.id,
      paymentChannel: captured.method
        ? String(captured.method).toUpperCase()
        : "ONLINE",
    };
  }

  const failed = items.find((item) => item.status === "failed");
  return {
    found: false,
    failedReason: failed?.error_description || null,
  };
}

export async function issueGatewayRefund(params: {
  razorpayPaymentId: string;
  amountInr: number;
  orderNumber: string;
}): Promise<{ refundId: string | null }> {
  if (!params.razorpayPaymentId || !params.razorpayPaymentId.startsWith("pay_")) {
    return { refundId: null };
  }
  const { isConfigured } = getRazorpayConfig();
  if (!isConfigured) {
    return { refundId: null };
  }
  const client = getRazorpayClient();
  const refund = await client.payments.refund(params.razorpayPaymentId, {
    amount: toPaise(params.amountInr),
    notes: {
      reason: `Order ${params.orderNumber} rejected by establishment`,
    },
  });
  return { refundId: refund?.id ? String(refund.id) : null };
}
