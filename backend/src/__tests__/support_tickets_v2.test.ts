import { describe, it, expect, beforeAll, afterAll } from "vitest";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import request from "supertest";
import type { RowDataPacket } from "mysql2/promise";
import { app } from "../server.js";
import { ensureV2Schema, execQuery, queryRows } from "../config/db.js";
import { signAccessToken } from "../middleware/auth.js";

describe("Campteen Customer Care Support Ticket API", () => {
  const suffix = Date.now().toString().slice(-6);
  const customerId = crypto.randomUUID();
  const customerEmail = `support.cust.${suffix}@gmail.com`;
  let customerToken = "";

  beforeAll(async () => {
    await ensureV2Schema();
    const passHash = await bcrypt.hash("SupportTest@2026!", 8);
    await execQuery(
      `INSERT INTO users (id, role_id, full_name, email, password_hash, email_verified, status, wallet_balance)
       VALUES (?, 1, 'Support Test Student', ?, ?, 1, 'ACTIVE', 100.00)`,
      [customerId, customerEmail, passHash]
    );
    customerToken = signAccessToken({ id: customerId, role: "CUSTOMER" });
  });

  afterAll(async () => {
    await execQuery("DELETE FROM support_tickets WHERE email LIKE ?", [
      `%${suffix}@gmail.com`,
    ]);
    await execQuery("DELETE FROM users WHERE id = ?", [customerId]);
  });

  it("returns configured public support info without exposing credentials or fake phones", async () => {
    const res = await request(app).get("/api/v2/public/support-info");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.supportEmail).toBeTruthy();
    expect(res.body.data.supportPhone).toBeNull();
    expect(Array.isArray(res.body.data.categories)).toBe(true);
  });

  it("rejects invalid support payload with clear validation error", async () => {
    const res = await request(app).post("/api/v2/public/support").send({
      fullName: "A",
      email: "not-an-email",
      category: "ORDER_ISSUE",
      message: "short",
    });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("persists guest and authenticated support tickets in MySQL and lists customer tickets", async () => {
    const guestEmail = `guest.${suffix}@gmail.com`;
    const guestRes = await request(app).post("/api/v2/public/support").send({
      fullName: "Guest Student",
      email: guestEmail,
      category: "ACCOUNT_OTP",
      message: "Did not receive email OTP verification within five minutes.",
    });
    expect(guestRes.status).toBe(201);
    expect(guestRes.body.data.ticketNumber).toMatch(/^SUP-[A-F0-9]{8}$/);

    const authRes = await request(app)
      .post("/api/v2/public/support")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        fullName: "Support Test Student",
        email: customerEmail,
        category: "PAYMENT_WALLET",
        orderNumber: "CB-TEST-104",
        message: "Wallet deduction happened before canteen rejected my order.",
      });
    expect(authRes.status).toBe(201);
    const createdTicketNo = authRes.body.data.ticketNumber as string;

    const dbRows = await queryRows<RowDataPacket[]>(
      "SELECT user_id, ticket_number, category, order_number, status FROM support_tickets WHERE ticket_number = ?",
      [createdTicketNo]
    );
    expect(dbRows.length).toBe(1);
    expect(dbRows[0].user_id).toBe(customerId);
    expect(dbRows[0].category).toBe("PAYMENT_WALLET");
    expect(dbRows[0].order_number).toBe("CB-TEST-104");
    expect(dbRows[0].status).toBe("OPEN");

    const listRes = await request(app)
      .get("/api/v2/customer/support/tickets")
      .set("Authorization", `Bearer ${customerToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.some((t: { ticket_number: string }) => t.ticket_number === createdTicketNo)).toBe(true);
  });
});
