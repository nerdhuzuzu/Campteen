import crypto from "node:crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import nodemailer from "nodemailer";
import { app, httpServer } from "../server.js";
import { queryRows, execQuery, ensureV2Schema } from "../config/db.js";
import { setTestNodemailerTransport } from "../services/otp.service.js";
import {
  setTestRazorpayClient,
  type RazorpayClientLike,
} from "../services/razorpay.service.js";

function computeCheckoutSig(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  secret: string
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");
}

function computeWebhookSig(rawBody: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

describe("CampusBite V2 — Razorpay Payment Gateway End-to-End Security & Resilience Suite", () => {
  let adminToken = "";
  let customerToken = "";
  let managerToken = "";
  let establishmentId = "";
  let menuItemId = "";

  const capturedOtps: Record<string, string> = {};
  const suffix = Date.now().toString().slice(-6);
  const customerEmail = `rzp.cust.${suffix}@gmail.com`;
  const managerEmail = `rzp.mgr.${suffix}@campusbite-v2.test`;

  const razorpayOrdersStore = new Map<
    string,
    {
      id: string;
      amount: number;
      currency: string;
      receipt?: string;
      status: string;
    }
  >();
  const razorpayPaymentsStore = new Map<
    string,
    {
      id: string;
      order_id: string;
      amount: number;
      currency: string;
      status: string;
      method: string;
      error_description?: string | null;
      captured: boolean;
    }
  >();

  let rzpSeq = 1;

  const mockRazorpayClient: RazorpayClientLike = {
    orders: {
      create: async (params) => {
        const id = `order_test_${suffix}_${rzpSeq++}`;
        const rec = {
          id,
          amount: Number(params.amount),
          currency: params.currency,
          receipt: params.receipt,
          status: "created",
        };
        razorpayOrdersStore.set(id, rec);
        return rec;
      },
      fetchPayments: async (orderId) => {
        const items = Array.from(razorpayPaymentsStore.values()).filter(
          (p) => p.order_id === orderId
        );
        return { items };
      },
    },
    payments: {
      fetch: async (paymentId) => {
        const p = razorpayPaymentsStore.get(paymentId);
        if (!p) {
          throw new Error(`Payment ${paymentId} not found`);
        }
        return p;
      },
      capture: async (paymentId, amount, currency) => {
        const p = razorpayPaymentsStore.get(paymentId);
        if (!p) throw new Error(`Payment ${paymentId} not found`);
        p.status = "captured";
        p.captured = true;
        return { id: p.id, status: "captured", amount, currency, method: p.method };
      },
      refund: async (paymentId, params) => {
        return {
          id: `rfnd_test_${suffix}_${rzpSeq++}`,
          status: "processed",
          amount: params?.amount,
        };
      },
    },
  };

  const rzpSecret =
    process.env.RAZORPAY_KEY_SECRET || "rzp_test_secret_unit_key";
  const rzpWebhookSecret =
    process.env.RAZORPAY_WEBHOOK_SECRET || rzpSecret;

  beforeAll(async () => {
    await ensureV2Schema();

    if (!process.env.RAZORPAY_KEY_ID) {
      process.env.RAZORPAY_KEY_ID = "rzp_test_unit12345678";
    }
    if (!process.env.RAZORPAY_KEY_SECRET) {
      process.env.RAZORPAY_KEY_SECRET = rzpSecret;
    }

    setTestRazorpayClient(mockRazorpayClient);

    const testTransporter = nodemailer.createTransport({ jsonTransport: true });
    const origSendMail = testTransporter.sendMail.bind(testTransporter);
    testTransporter.sendMail = (async (mailOptions: any) => {
      const info = await origSendMail(mailOptions);
      const match = String(mailOptions.text || "").match(
        /VERIFICATION CODE:\s*(\d{6})/
      );
      if (match) {
        capturedOtps[String(mailOptions.to || "").toLowerCase()] = match[1];
      }
      return info;
    }) as any;
    testTransporter.verify = (async () => true) as any;
    setTestNodemailerTransport(testTransporter);

    // 1. Login bootstrap admin
    const adminLogin = await request(app)
      .post("/api/v2/auth/admin/login")
      .send({
        identifier:
          process.env.BOOTSTRAP_ADMIN_EMAIL ||
          process.env.ADMIN_BOOTSTRAP_EMAIL ||
          "admin@campusbite-v2.com",
        password:
          process.env.BOOTSTRAP_ADMIN_PASSWORD ||
          process.env.ADMIN_BOOTSTRAP_PASSWORD ||
          "AdminV2@2026!",
      });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.data.token;

    // 2. Create establishment + manager + ₹200 dish (total with 5% GST = ₹210 -> 21000 paise)
    const estRes = await request(app)
      .post("/api/v2/admin/establishments")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: `Razorpay Test Bistro ${suffix}`,
        type: "CANTEEN",
        location: "Main Quad",
        status: "ACTIVE",
      });
    expect(estRes.status).toBe(201);
    establishmentId = estRes.body.data.id;

    const mgrRes = await request(app)
      .post("/api/v2/admin/managers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        fullName: "RZP Kitchen Manager",
        email: managerEmail,
        password: "Manager@2026!",
        canteenId: establishmentId,
      });
    expect(mgrRes.status).toBe(201);

    const mgrLogin = await request(app)
      .post("/api/v2/auth/manager/login")
      .send({ identifier: managerEmail, password: "Manager@2026!" });
    expect(mgrLogin.status).toBe(200);
    managerToken = mgrLogin.body.data.token;

    const itemRes = await request(app)
      .post("/api/v2/manager/menu")
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        name: "Chef Special Masala Dosa",
        price: 200,
        dietaryType: "VEG",
        preparationTime: 10,
        stockQuantity: 100,
        isAvailable: true,
      });
    expect(itemRes.status).toBe(201);
    menuItemId = itemRes.body.data.id;

    // 3. Register verified customer via Email OTP
    await request(app)
      .post("/api/v2/auth/customer/send-otp")
      .send({ target: customerEmail, channel: "EMAIL", purpose: "SIGNUP" });
    const otp = capturedOtps[customerEmail];
    expect(otp).toMatch(/^\d{6}$/);

    const regRes = await request(app)
      .post("/api/v2/auth/customer/register")
      .send({
        fullName: "Razorpay Test Customer",
        channel: "EMAIL",
        email: customerEmail,
        otp,
        password: "Customer@2026!",
        confirmPassword: "Customer@2026!",
      });
    expect(regRes.status).toBe(201);
    customerToken = regRes.body.data.token;
  }, 20000);

  afterAll(async () => {
    setTestRazorpayClient(null);
    setTestNodemailerTransport(null);

    const testEmails = [customerEmail, managerEmail];
    const emailPh = testEmails.map(() => "?").join(",");

    await execQuery(
      `DELETE FROM payment_webhook_events WHERE event_id = ?`,
      [`evt_wh_${suffix}`]
    );

    if (establishmentId) {
      await execQuery(`DELETE FROM reviews WHERE canteen_id = ?`, [establishmentId]);
      await execQuery(`DELETE FROM payments WHERE canteen_id = ?`, [establishmentId]);
      await execQuery(
        `DELETE oi FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.canteen_id = ?`,
        [establishmentId]
      );
      await execQuery(`DELETE FROM orders WHERE canteen_id = ?`, [establishmentId]);
      await execQuery(`DELETE FROM menu_items WHERE canteen_id = ?`, [establishmentId]);
      await execQuery(`DELETE FROM canteen_managers WHERE canteen_id = ?`, [establishmentId]);
      await execQuery(`DELETE FROM audit_logs WHERE canteen_id = ?`, [establishmentId]);
      await execQuery(`DELETE FROM canteens WHERE id = ?`, [establishmentId]);
    }

    await execQuery(
      `DELETE FROM otp_verifications WHERE target IN (${emailPh}) OR email IN (${emailPh})`,
      [...testEmails, ...testEmails]
    );
    await execQuery(
      `DELETE n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email IN (${emailPh})`,
      testEmails
    );
    await execQuery(
      `DELETE s FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email IN (${emailPh})`,
      testEmails
    );
    await execQuery(`DELETE FROM users WHERE email IN (${emailPh})`, testEmails);

    httpServer.close();
  });

  it("Scenario 1 & 7: Successful UPI payment verification + idempotent duplicate callback protection", async () => {
    const idemKey = `upi-idem-${suffix}`;
    const orderRes = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: establishmentId,
        items: [{ menuItemId, quantity: 1 }],
        paymentMethod: "RAZORPAY",
        idempotencyKey: idemKey,
      });

    expect(orderRes.status).toBe(201);
    expect(orderRes.body.data.payment_status).toBe("PENDING");
    expect(orderRes.body.data.amountPaise).toBe(21000);
    const orderId = orderRes.body.data.id;
    const rzpOrderId = orderRes.body.data.gatewayOrderId;
    expect(rzpOrderId).toBeTruthy();

    // Scenario 11: Customer refreshes checkout and resubmits same idempotencyKey -> returns same order without duplicate
    const refreshRetry = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: establishmentId,
        items: [{ menuItemId, quantity: 1 }],
        paymentMethod: "RAZORPAY",
        idempotencyKey: idemKey,
      });
    expect(refreshRetry.status).toBe(200);
    expect(refreshRetry.body.data.id).toBe(orderId);

    // Record simulated UPI captured payment in Razorpay store
    const rzpPayId = `pay_upi_${suffix}`;
    razorpayPaymentsStore.set(rzpPayId, {
      id: rzpPayId,
      order_id: rzpOrderId,
      amount: 21000,
      currency: "INR",
      status: "captured",
      method: "upi",
      captured: true,
    });

    const sig = computeCheckoutSig(rzpOrderId, rzpPayId, rzpSecret);
    const verifyRes = await request(app)
      .post("/api/v2/customer/payments/verify")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: rzpPayId,
        razorpaySignature: sig,
      });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.alreadyVerified).toBe(false);
    expect(verifyRes.body.data.paymentChannel).toBe("UPI");

    // Verify MySQL persistence
    const [dbOrder] = await queryRows<any[]>(
      "SELECT payment_status FROM orders WHERE id = ?",
      [orderId]
    );
    const [dbPay] = await queryRows<any[]>(
      "SELECT status, gateway_payment_id, payment_channel, paid_at FROM payments WHERE order_id = ?",
      [orderId]
    );
    expect(dbOrder.payment_status).toBe("PAID");
    expect(dbPay.status).toBe("SUCCESS");
    expect(dbPay.gateway_payment_id).toBe(rzpPayId);
    expect(dbPay.payment_channel).toBe("UPI");
    expect(dbPay.paid_at).toBeTruthy();

    // Scenario 7: Duplicate callback with same payment ID is strictly idempotent
    const dupCallback = await request(app)
      .post("/api/v2/customer/payments/verify")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: rzpPayId,
        razorpaySignature: sig,
      });
    expect(dupCallback.status).toBe(200);
    expect(dupCallback.body.alreadyVerified).toBe(true);
  });

  it("Scenario 2: Successful Card payment verification", async () => {
    const orderRes = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: establishmentId,
        items: [{ menuItemId, quantity: 1 }],
        paymentMethod: "RAZORPAY",
        idempotencyKey: `card-${suffix}`,
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.id;
    const rzpOrderId = orderRes.body.data.gatewayOrderId;

    const rzpPayId = `pay_card_${suffix}`;
    razorpayPaymentsStore.set(rzpPayId, {
      id: rzpPayId,
      order_id: rzpOrderId,
      amount: 21000,
      currency: "INR",
      status: "captured",
      method: "card",
      captured: true,
    });

    const sig = computeCheckoutSig(rzpOrderId, rzpPayId, rzpSecret);
    const verifyRes = await request(app)
      .post("/api/v2/customer/payments/verify")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: rzpPayId,
        razorpaySignature: sig,
      });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.paymentChannel).toBe("CARD");
  });

  it("Scenario 3, 4 & 5: Payment failure, checkout cancellation, and retrying payment on the SAME order without duplicate order", async () => {
    const orderRes = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: establishmentId,
        items: [{ menuItemId, quantity: 1 }],
        paymentMethod: "RAZORPAY",
        idempotencyKey: `retry-${suffix}`,
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.id;
    const firstRzpOrderId = orderRes.body.data.gatewayOrderId;

    // Customer dismisses modal (Scenario 4) -> remains PENDING
    const dismissRes = await request(app)
      .post("/api/v2/customer/payments/fail")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId,
        razorpayOrderId: firstRzpOrderId,
        cancelledByUser: true,
        reason: "Closed Razorpay modal",
      });
    expect(dismissRes.status).toBe(200);
    expect(dismissRes.body.data.paymentStatus).toBe("PENDING");

    // Payment explicitly fails (Scenario 3) -> marked FAILED
    const failRes = await request(app)
      .post("/api/v2/customer/payments/fail")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId,
        razorpayOrderId: firstRzpOrderId,
        cancelledByUser: false,
        reason: "Bank declined UPI PIN",
      });
    expect(failRes.status).toBe(200);
    expect(failRes.body.data.paymentStatus).toBe("FAILED");

    // Manager CANNOT manually accept or mark an unpaid RAZORPAY order paid
    const mgrAcceptUnpaid = await request(app)
      .patch(`/api/v2/manager/orders/${orderId}/status`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ status: "ACCEPTED" });
    expect(mgrAcceptUnpaid.status).toBe(400);

    // Scenario 5: Retry payment on the SAME order
    const retryRes = await request(app)
      .post("/api/v2/customer/payments/create-order")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ orderId, forceNew: true });
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.orderId).toBe(orderId);
    const newRzpOrderId = retryRes.body.data.gatewayOrderId;
    expect(newRzpOrderId).not.toBe(firstRzpOrderId);

    const retryPayId = `pay_retry_${suffix}`;
    razorpayPaymentsStore.set(retryPayId, {
      id: retryPayId,
      order_id: newRzpOrderId,
      amount: 21000,
      currency: "INR",
      status: "captured",
      method: "upi",
      captured: true,
    });

    const sig = computeCheckoutSig(newRzpOrderId, retryPayId, rzpSecret);
    const verifyRetry = await request(app)
      .post("/api/v2/customer/payments/verify")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId,
        razorpayOrderId: newRzpOrderId,
        razorpayPaymentId: retryPayId,
        razorpaySignature: sig,
      });
    expect(verifyRetry.status).toBe(200);
  });

  it("Scenario 6 & 12: Rejects invalid signature & blocks payment amount manipulation attempts", async () => {
    // Pass tampered total_amount / price fields in body -> backend ignores them and uses DB price ₹210
    const orderRes = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: establishmentId,
        items: [{ menuItemId, quantity: 1 }],
        paymentMethod: "RAZORPAY",
        totalAmount: 1,
        price: 1,
        idempotencyKey: `tamper-${suffix}`,
      });
    expect(orderRes.status).toBe(201);
    expect(Number(orderRes.body.data.total_amount)).toBe(210);
    expect(orderRes.body.data.amountPaise).toBe(21000);

    const orderId = orderRes.body.data.id;
    const rzpOrderId = orderRes.body.data.gatewayOrderId;
    const tamperedPayId = `pay_tampered_${suffix}`;

    // Gateway received only ₹1 (100 paise) instead of ₹210 (21000 paise)
    razorpayPaymentsStore.set(tamperedPayId, {
      id: tamperedPayId,
      order_id: rzpOrderId,
      amount: 100,
      currency: "INR",
      status: "captured",
      method: "upi",
      captured: true,
    });

    // Scenario 6: Invalid signature -> 400
    const badSigRes = await request(app)
      .post("/api/v2/customer/payments/verify")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: tamperedPayId,
        razorpaySignature: "0".repeat(64),
      });
    expect(badSigRes.status).toBe(400);

    // Scenario 12: Valid signature but mismatched gateway amount -> 400 (blocks underpayment!)
    const validSigForTamper = computeCheckoutSig(
      rzpOrderId,
      tamperedPayId,
      rzpSecret
    );
    const amountMismatchRes = await request(app)
      .post("/api/v2/customer/payments/verify")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: tamperedPayId,
        razorpaySignature: validSigForTamper,
      });
    expect(amountMismatchRes.status).toBe(400);
    expect(amountMismatchRes.body.error).toContain("amount mismatch");

    const [dbOrder] = await queryRows<any[]>(
      "SELECT payment_status FROM orders WHERE id = ?",
      [orderId]
    );
    expect(dbOrder.payment_status).toBe("PENDING");
  });

  it("Scenario 8, 9 & 10: Raw body webhook capture, duplicate webhook deduplication, and network-drop sync reconciliation", async () => {
    const orderRes = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: establishmentId,
        items: [{ menuItemId, quantity: 1 }],
        paymentMethod: "RAZORPAY",
        idempotencyKey: `webhook-${suffix}`,
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.id;
    const rzpOrderId = orderRes.body.data.gatewayOrderId;
    const payId = `pay_wh_${suffix}`;

    const webhookPayload = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: payId,
            order_id: rzpOrderId,
            amount: 21000,
            currency: "INR",
            method: "netbanking",
            status: "captured",
          },
        },
      },
    });

    // Reject forged webhook signature
    const badWh = await request(app)
      .post("/api/v2/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", "bad_signature")
      .send(webhookPayload);
    expect(badWh.status).toBe(400);

    // Valid raw webhook capture when customer frontend closed (Scenario 9)
    const whSig = computeWebhookSig(webhookPayload, rzpWebhookSecret);
    const eventId = `evt_wh_${suffix}`;
    const goodWh = await request(app)
      .post("/api/v2/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", whSig)
      .set("x-razorpay-event-id", eventId)
      .send(webhookPayload);
    expect(goodWh.status).toBe(200);
    expect(goodWh.body.duplicate).toBe(false);

    // Duplicate webhook replay with same event ID (Scenario 8) -> idempotent
    const dupWh = await request(app)
      .post("/api/v2/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", whSig)
      .set("x-razorpay-event-id", eventId)
      .send(webhookPayload);
    expect(dupWh.status).toBe(200);
    expect(dupWh.body.duplicate).toBe(true);

    // Verify order is now PAID
    const [dbOrder] = await queryRows<any[]>(
      "SELECT payment_status FROM orders WHERE id = ?",
      [orderId]
    );
    expect(dbOrder.payment_status).toBe("PAID");

    // Scenario 10: Separate order where frontend closed & webhook didn't arrive yet -> sync endpoint recovers payment!
    const syncOrderRes = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: establishmentId,
        items: [{ menuItemId, quantity: 1 }],
        paymentMethod: "RAZORPAY",
        idempotencyKey: `sync-${suffix}`,
      });
    const syncOrderId = syncOrderRes.body.data.id;
    const syncRzpOrderId = syncOrderRes.body.data.gatewayOrderId;
    const syncPayId = `pay_sync_${suffix}`;
    razorpayPaymentsStore.set(syncPayId, {
      id: syncPayId,
      order_id: syncRzpOrderId,
      amount: 21000,
      currency: "INR",
      status: "captured",
      method: "wallet",
      captured: true,
    });

    const syncApiRes = await request(app)
      .post(`/api/v2/customer/payments/sync/${syncOrderId}`)
      .set("Authorization", `Bearer ${customerToken}`);
    expect(syncApiRes.status).toBe(200);
    expect(syncApiRes.body.data.paid).toBe(true);
    expect(syncApiRes.body.data.paymentStatus).toBe("PAID");
    expect(syncApiRes.body.data.razorpayPaymentId).toBe(syncPayId);
  });

  it("Manager & Admin payment monitoring APIs return filtered records and accurate MySQL aggregates", async () => {
    const mgrPaid = await request(app)
      .get("/api/v2/manager/orders?paymentStatus=PAID&paymentMethod=RAZORPAY")
      .set("Authorization", `Bearer ${managerToken}`);
    expect(mgrPaid.status).toBe(200);
    expect(mgrPaid.body.data.length).toBeGreaterThanOrEqual(4);
    expect(mgrPaid.body.data[0].transaction_ref).toBeTruthy();

    const adminPay = await request(app)
      .get("/api/v2/admin/payments?method=RAZORPAY&status=SUCCESS")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminPay.status).toBe(200);
    expect(adminPay.body.summary.totalOnlineCollections).toBeGreaterThanOrEqual(
      1050
    );
    expect(adminPay.body.summary.successfulOnlineTransactions).toBeGreaterThanOrEqual(
      5
    );
  });
});
