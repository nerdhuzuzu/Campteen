import { describe, it, expect, beforeAll, afterAll } from "vitest";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";
import request from "supertest";
import type { RowDataPacket } from "mysql2/promise";
import { app } from "../server.js";
import { ensureV2Schema, execQuery, queryRows } from "../config/db.js";
import {
  buildCampteenOtpEmailHtml,
  setTestEmailApiFetch,
  setTestNodemailerTransport,
  verifySmtpConnectionHealth,
} from "../services/otp.service.js";
import {
  GoogleAuthError,
  setTestGoogleTokenVerifier,
} from "../services/googleAuth.service.js";

describe("Campteen — Google OAuth 2.0, RBAC Isolation & OTP Sender (campteen.zeal@gmail.com)", () => {
  const suffix = Date.now().toString().slice(-6);
  const googleNewEmail = `google.new.${suffix}@gmail.com`;
  const hybridEmail = `hybrid.cust.${suffix}@gmail.com`;
  const managerEmail = `oauth.mgr.${suffix}@campteen.test`;
  const adminEmail = `oauth.adm.${suffix}@campteen.test`;

  const canteenId = crypto.randomUUID();
  const managerId = crypto.randomUUID();
  const adminId = crypto.randomUUID();
  const hybridId = crypto.randomUUID();

  const capturedFromHeaders: string[] = [];

  beforeAll(async () => {
    await ensureV2Schema();
    const passHash = await bcrypt.hash("AuthSuite@2026!", 8);

    // Seed existing Customer (password-registered) to verify duplicate prevention + hybrid linking
    await execQuery(
      `INSERT INTO users (id, role_id, full_name, email, password_hash, email_verified, status)
       VALUES (?, 1, 'Existing Email Customer', ?, ?, 1, 'ACTIVE')`,
      [hybridId, hybridEmail, passHash]
    );

    // Seed active Canteen + Manager + Admin to test role isolation & separate password login
    await execQuery(
      `INSERT INTO canteens (id, name, type, location, status, qr_token)
       VALUES (?, 'Auth Test Canteen', 'CANTEEN', 'Block Z', 'ACTIVE', ?)`,
      [canteenId, `auth-c-${suffix}`]
    );
    await execQuery(
      `INSERT INTO users (id, role_id, full_name, email, password_hash, email_verified, status)
       VALUES (?, 2, 'Auth Test Manager', ?, ?, 1, 'ACTIVE')`,
      [managerId, managerEmail, passHash]
    );
    await execQuery(
      `INSERT INTO canteen_managers (id, canteen_id, user_id) VALUES (?, ?, ?)`,
      [crypto.randomUUID(), canteenId, managerId]
    );
    await execQuery(
      `INSERT INTO users (id, role_id, full_name, email, password_hash, email_verified, status)
       VALUES (?, 3, 'Auth Test Admin', ?, ?, 1, 'ACTIVE')`,
      [adminId, adminEmail, passHash]
    );

    // Mock Google ID token verification for deterministic token-payload tests
    setTestGoogleTokenVerifier(async (idToken: string) => {
      if (idToken === "tok-new-google-customer-valid") {
        return {
          sub: `google-sub-new-${suffix}`,
          email: googleNewEmail,
          name: "Ananya Google Student",
          picture: "https://lh3.googleusercontent.com/a/sample-avatar.jpg",
          emailVerified: true,
        };
      }
      if (idToken === "tok-hybrid-customer-valid") {
        return {
          sub: `google-sub-hybrid-${suffix}`,
          email: hybridEmail,
          name: "Existing Email Customer",
          picture: "https://lh3.googleusercontent.com/a/hybrid-avatar.jpg",
          emailVerified: true,
        };
      }
      if (idToken === "tok-manager-escalation-attempt") {
        return {
          sub: `google-sub-mgr-${suffix}`,
          email: managerEmail,
          name: "Manager Impersonator",
          picture: null,
          emailVerified: true,
        };
      }
      if (idToken === "tok-admin-escalation-attempt") {
        return {
          sub: `google-sub-adm-${suffix}`,
          email: adminEmail,
          name: "Admin Impersonator",
          picture: null,
          emailVerified: true,
        };
      }
      if (idToken === "tok-unprovisioned-google-user") {
        return {
          sub: `google-sub-unknown-${suffix}`,
          email: `unknown.${suffix}@gmail.com`,
          name: "Random Stranger",
          picture: null,
          emailVerified: true,
        };
      }
      throw new GoogleAuthError("Invalid or expired Google token", 401, "INVALID_GOOGLE_TOKEN");
    });
  });

  afterAll(async () => {
    setTestGoogleTokenVerifier(null);
    setTestNodemailerTransport(null);
    setTestEmailApiFetch(null);

    await execQuery(
      `DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email IN (?, ?, ?, ?))`,
      [googleNewEmail, hybridEmail, managerEmail, adminEmail]
    );
    await execQuery(
      `DELETE FROM audit_logs WHERE actor_id IN (SELECT id FROM users WHERE email IN (?, ?, ?, ?))`,
      [googleNewEmail, hybridEmail, managerEmail, adminEmail]
    );
    await execQuery("DELETE FROM canteen_managers WHERE canteen_id = ?", [canteenId]);
    await execQuery("DELETE FROM canteens WHERE id = ?", [canteenId]);
    await execQuery(
      "DELETE FROM users WHERE email IN (?, ?, ?, ?)",
      [googleNewEmail, hybridEmail, managerEmail, adminEmail]
    );
  });

  it("1. Registers and signs in a new Customer via Google OAuth 2.0, saving name, email, and avatar", async () => {
    const res = await request(app)
      .post("/api/v2/auth/customer/google")
      .send({ idToken: "tok-new-google-customer-valid" });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.role).toBe("CUSTOMER");
    expect(res.body.data.user.email).toBe(googleNewEmail);
    expect(res.body.data.user.fullName).toBe("Ananya Google Student");
    expect(res.body.data.user.avatarUrl).toBe(
      "https://lh3.googleusercontent.com/a/sample-avatar.jpg"
    );

    const [dbRow] = await queryRows<RowDataPacket[]>(
      "SELECT id, auth_provider, google_sub, avatar_url, email_verified FROM users WHERE email = ?",
      [googleNewEmail]
    );
    expect(dbRow.auth_provider).toBe("GOOGLE");
    expect(dbRow.google_sub).toBe(`google-sub-new-${suffix}`);
    expect(dbRow.email_verified).toBe(1);

    // /auth/me returns the hydrated Google user profile
    const meRes = await request(app)
      .get("/api/v2/auth/me")
      .set("Authorization", `Bearer ${res.body.data.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.avatarUrl).toBe(
      "https://lh3.googleusercontent.com/a/sample-avatar.jpg"
    );
  });

  it("2. Prevents duplicate accounts when an existing email Customer signs in with Google & preserves email/password login", async () => {
    const googleRes = await request(app)
      .post("/api/v2/auth/customer/google")
      .send({ idToken: "tok-hybrid-customer-valid" });

    expect(googleRes.status).toBe(200);
    expect(googleRes.body.data.user.id).toBe(hybridId);

    const rows = await queryRows<RowDataPacket[]>(
      "SELECT id, auth_provider, google_sub, avatar_url FROM users WHERE LOWER(email) = ?",
      [hybridEmail]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].auth_provider).toBe("HYBRID");
    expect(rows[0].google_sub).toBe(`google-sub-hybrid-${suffix}`);

    // Existing email + password login still works seamlessly
    const pwLogin = await request(app)
      .post("/api/v2/auth/customer/login")
      .send({ identifier: hybridEmail, password: "AuthSuite@2026!" });
    expect(pwLogin.status).toBe(200);
    expect(pwLogin.body.data.user.id).toBe(hybridId);
  });

  it("3. Strictly blocks Manager and Admin accounts from Google Customer Sign-In (RBAC enforcement)", async () => {
    const mgrAttempt = await request(app)
      .post("/api/v2/auth/customer/google")
      .send({ idToken: "tok-manager-escalation-attempt" });
    expect(mgrAttempt.status).toBe(403);
    expect(mgrAttempt.body.code).toBe("ROLE_NOT_ALLOWED_FOR_GOOGLE_AUTH");

    const admAttempt = await request(app)
      .post("/api/v2/auth/customer/google")
      .send({ idToken: "tok-admin-escalation-attempt" });
    expect(admAttempt.status).toBe(403);
    expect(admAttempt.body.code).toBe("ROLE_NOT_ALLOWED_FOR_GOOGLE_AUTH");

    // Verify Manager and Admin password portals remain fully functional separately
    const mgrLogin = await request(app)
      .post("/api/v2/auth/manager/login")
      .send({ identifier: managerEmail, password: "AuthSuite@2026!" });
    expect(mgrLogin.status).toBe(200);
    expect(mgrLogin.body.data.user.role).toBe("MANAGER");

    const admLogin = await request(app)
      .post("/api/v2/auth/admin/login")
      .send({ identifier: adminEmail, password: "AuthSuite@2026!" });
    expect(admLogin.status).toBe(200);
    expect(admLogin.body.data.user.role).toBe("ADMIN");
  });

  it("4. Rejects invalid Google ID tokens cleanly with 401", async () => {
    const badRes = await request(app)
      .post("/api/v2/auth/customer/google")
      .send({ idToken: "tok-tampered-or-expired-token-value" });
    expect(badRes.status).toBe(401);
    expect(badRes.body.success).toBe(false);
  });

  it("5. Sends OTP verification emails from campteen.zeal@gmail.com and updates support templates", async () => {
    const tpl = buildCampteenOtpEmailHtml({
      otpCode: "123456",
      purpose: "SIGNUP",
      recipientEmail: "student.test@gmail.com",
    });
    expect(tpl.text).toContain("campteen.zeal@gmail.com");
    expect(tpl.html).toContain("campteen.zeal@gmail.com");
    expect(tpl.text).not.toContain("huzefkhan890@gmail.com");

    const testTransport = nodemailer.createTransport({ jsonTransport: true });
    const origSend = testTransport.sendMail.bind(testTransport);
    testTransport.sendMail = (async (mailOptions: any) => {
      capturedFromHeaders.push(String(mailOptions.from || ""));
      return origSend(mailOptions);
    }) as any;
    testTransport.verify = (async () => true) as any;
    setTestNodemailerTransport(testTransport);

    const otpRecipient = `otp.sender.${suffix}@gmail.com`;
    const sendRes = await request(app)
      .post("/api/v2/auth/customer/send-otp")
      .send({ target: otpRecipient, channel: "EMAIL", purpose: "SIGNUP" });

    expect(sendRes.status).toBe(200);
    expect(capturedFromHeaders[0]).toContain("campteen.zeal@gmail.com");

    await execQuery("DELETE FROM otp_verifications WHERE target = ?", [otpRecipient]);
  });

  it("6. Restricts Google Sign-In strictly to Customers only (Manager & Admin Google endpoints unavailable)", async () => {
    const mgrGoogleRes = await request(app)
      .post("/api/v2/auth/manager/google")
      .send({ idToken: "tok-manager-escalation-attempt" });
    expect(mgrGoogleRes.status).toBe(404);

    const admGoogleRes = await request(app)
      .post("/api/v2/auth/admin/google")
      .send({ idToken: "tok-admin-escalation-attempt" });
    expect(admGoogleRes.status).toBe(404);

    const mgrCustAttempt = await request(app)
      .post("/api/v2/auth/customer/google")
      .send({ idToken: "tok-manager-escalation-attempt" });
    expect(mgrCustAttempt.status).toBe(403);
    expect(mgrCustAttempt.body.code).toBe("ROLE_NOT_ALLOWED_FOR_GOOGLE_AUTH");
  });

  it("7. Dispatches OTP via Brevo HTTPS API (port 443) when BREVO_API_KEY is configured and reports HTTPS status", async () => {
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevResend = process.env.RESEND_API_KEY;
    const otpRecipient = `brevo.otp.${suffix}@gmail.com`;
    const capturedCalls: Array<{ url: string; headers: Record<string, string>; body: any }> = [];

    try {
      setTestNodemailerTransport(null);
      process.env.BREVO_API_KEY = "xkeysib-test-brevo-key";
      delete process.env.RESEND_API_KEY;

      setTestEmailApiFetch((async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        const headers = (init?.headers || {}) as Record<string, string>;
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        capturedCalls.push({ url, headers, body });

        if (url.endsWith("/v3/account")) {
          return new Response(JSON.stringify({ email: "campteen.zeal@gmail.com" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ messageId: "<brevo-msg-test-123>" }), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch);

      const health = await verifySmtpConnectionHealth();
      expect(health.verified).toBe(true);
      expect(health.provider).toBe("BREVO_API");
      expect(health.port).toBe(443);

      const statusRes = await request(app).get("/api/v2/auth/otp-status");
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.email.provider).toBe("BREVO_API");
      expect(statusRes.body.data.email.host).toBe("api.brevo.com");
      expect(statusRes.body.data.email.port).toBe(443);
      expect(statusRes.body.data.email.tlsMode).toBe("HTTPS");

      const sendRes = await request(app)
        .post("/api/v2/auth/customer/send-otp")
        .send({ target: otpRecipient, channel: "EMAIL", purpose: "SIGNUP" });

      expect(sendRes.status).toBe(200);
      expect(sendRes.body.data.providerName).toBe("BREVO_API");

      const emailCall = capturedCalls.find((c) => c.url === "https://api.brevo.com/v3/smtp/email");
      expect(emailCall).toBeTruthy();
      expect(emailCall?.headers["api-key"]).toBe("xkeysib-test-brevo-key");
      expect(emailCall?.body.sender.email).toBe("campteen.zeal@gmail.com");
      expect(emailCall?.body.to[0].email).toBe(otpRecipient);
    } finally {
      setTestEmailApiFetch(null);
      if (prevBrevo === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = prevBrevo;
      if (prevResend === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevResend;
      await execQuery("DELETE FROM otp_verifications WHERE target = ?", [otpRecipient]);
    }
  });

  it("8. Maps Brevo 401 auth errors cleanly and supports Resend HTTPS API (port 443)", async () => {
    const prevBrevo = process.env.BREVO_API_KEY;
    const prevResend = process.env.RESEND_API_KEY;
    const badRecipient = `brevo.fail.${suffix}@gmail.com`;
    const resendRecipient = `resend.otp.${suffix}@gmail.com`;

    try {
      setTestNodemailerTransport(null);
      process.env.BREVO_API_KEY = "xkeysib-invalid-key";
      delete process.env.RESEND_API_KEY;

      setTestEmailApiFetch((async () => {
        return new Response(JSON.stringify({ message: "Key not found" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch);

      const failRes = await request(app)
        .post("/api/v2/auth/customer/send-otp")
        .send({ target: badRecipient, channel: "EMAIL", purpose: "SIGNUP" });

      expect(failRes.status).toBe(502);
      expect(failRes.body.failureCategory).toBe("BREVO_AUTH_REJECTED");

      delete process.env.BREVO_API_KEY;
      process.env.RESEND_API_KEY = "re_test_resend_key";

      setTestEmailApiFetch((async (input: string | URL | Request) => {
        const url = String(input);
        if (url.endsWith("/domains")) {
          return new Response(JSON.stringify({ data: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ id: "resend_msg_456" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch);

      const okRes = await request(app)
        .post("/api/v2/auth/customer/send-otp")
        .send({ target: resendRecipient, channel: "EMAIL", purpose: "SIGNUP" });

      expect(okRes.status).toBe(200);
      expect(okRes.body.data.providerName).toBe("RESEND_API");
    } finally {
      setTestEmailApiFetch(null);
      if (prevBrevo === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = prevBrevo;
      if (prevResend === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevResend;
      await execQuery("DELETE FROM otp_verifications WHERE target IN (?, ?)", [
        badRecipient,
        resendRecipient,
      ]);
    }
  });
});
