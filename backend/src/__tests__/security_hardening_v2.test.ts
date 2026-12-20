import { describe, it, expect, beforeAll, afterAll } from "vitest";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import request from "supertest";
import { app } from "../server.js";
import { execQuery, ensureV2Schema, queryRows } from "../config/db.js";
import { signAccessToken } from "../middleware/auth.js";

describe("Security Hardening Verification", () => {
  const testEmail = `sec.cust.${Date.now().toString().slice(-6)}@gmail.com`;
  let customerId = "";
  let customerToken = "";

  beforeAll(async () => {
    await ensureV2Schema();
    customerId = crypto.randomUUID();
    const passHash = await bcrypt.hash("SecurityTest@2026", 8);
    await execQuery(
      `INSERT INTO users (id, role_id, full_name, email, password_hash, email_verified, status, wallet_balance)
       VALUES (?, 1, 'Security Test Customer', ?, ?, 1, 'ACTIVE', 0.00)`,
      [customerId, testEmail, passHash]
    );
    customerToken = signAccessToken({ id: customerId, role: "CUSTOMER" });
  });

  afterAll(async () => {
    if (customerId) {
      await execQuery("DELETE FROM wallet_ledger WHERE user_id = ?", [customerId]);
      await execQuery("DELETE FROM users WHERE id = ?", [customerId]);
    }
  });

  it("rejects insecure fallback JWT secret when NODE_ENV=production and V2_JWT_SECRET is missing", () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.V2_JWT_SECRET;
    try {
      process.env.NODE_ENV = "production";
      delete process.env.V2_JWT_SECRET;
      expect(() => signAccessToken({ id: "u1", role: "CUSTOMER" })).toThrow(
        /CRITICAL SECURITY ERROR/
      );
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) process.env.V2_JWT_SECRET = prevSecret;
      else delete process.env.V2_JWT_SECRET;
    }
  });

  it("deduplicates concurrent/repeated wallet top-up requests with the same idempotencyKey", async () => {
    const idemKey = `sec-topup-${Date.now()}`;
    const first = await request(app)
      .post("/api/v2/customer/wallet/topup")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ amount: 250, idempotencyKey: idemKey });

    expect(first.status).toBe(201);
    expect(first.body.data.balanceAfter).toBe(250);
    expect(first.body.data.deduplicated).toBe(false);

    const replay = await request(app)
      .post("/api/v2/customer/wallet/topup")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ amount: 250, idempotencyKey: idemKey });

    expect(replay.status).toBe(200);
    expect(replay.body.data.balanceAfter).toBe(250);
    expect(replay.body.data.deduplicated).toBe(true);

    const [row] = await queryRows(
      "SELECT wallet_balance FROM users WHERE id = ?",
      [customerId]
    );
    expect(Number((row as any).wallet_balance)).toBe(250);
  });

  it("applies targeted rate-limit headers on auth and wallet endpoints", async () => {
    const res = await request(app)
      .post("/api/v2/auth/customer/login")
      .send({ identifier: testEmail, password: "wrong-password" });

    expect(res.status).toBe(401);
    expect(res.headers["ratelimit-limit"]).toBeDefined();
    expect(res.headers["ratelimit-remaining"]).toBeDefined();
  });
});
