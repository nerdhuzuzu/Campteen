import { describe, it, expect, beforeAll, afterAll } from "vitest";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import request from "supertest";
import type { RowDataPacket } from "mysql2/promise";
import { app } from "../server.js";
import { ensureV2Schema, execQuery, queryRows } from "../config/db.js";
import { signAccessToken } from "../middleware/auth.js";

describe("Campteen Live Order Queue Soft Archive & Order History", () => {
  const suffix = Date.now().toString().slice(-6);
  const customerId = crypto.randomUUID();
  const manager1Id = crypto.randomUUID();
  const manager2Id = crypto.randomUUID();
  const canteen1Id = crypto.randomUUID();
  const canteen2Id = crypto.randomUUID();
  const menuItemId = crypto.randomUUID();

  let customerToken = "";
  let manager1Token = "";
  let manager2Token = "";
  let completedOrderId = "";
  let completedOrderNumber = "";
  let completedTokenNumber = 0;
  let rejectedOrderId = "";

  beforeAll(async () => {
    await ensureV2Schema();
    const passHash = await bcrypt.hash("QueueHist@2026!", 8);

    await execQuery(
      `INSERT INTO users (id, role_id, full_name, email, password_hash, email_verified, status, wallet_balance)
       VALUES (?, 1, 'History Test Student', ?, ?, 1, 'ACTIVE', 500.00)`,
      [customerId, `hist.cust.${suffix}@gmail.com`, passHash]
    );
    await execQuery(
      `INSERT INTO users (id, role_id, full_name, email, password_hash, email_verified, status)
       VALUES (?, 2, 'History Test Manager 1', ?, ?, 1, 'ACTIVE')`,
      [manager1Id, `hist.mgr1.${suffix}@gmail.com`, passHash]
    );
    await execQuery(
      `INSERT INTO users (id, role_id, full_name, email, password_hash, email_verified, status)
       VALUES (?, 2, 'History Test Manager 2', ?, ?, 1, 'ACTIVE')`,
      [manager2Id, `hist.mgr2.${suffix}@gmail.com`, passHash]
    );

    await execQuery(
      `INSERT INTO canteens (id, name, type, description, location, status, qr_token)
       VALUES (?, ?, 'CANTEEN', 'Queue test outlet 1', 'Block Q', 'ACTIVE', ?)`,
      [canteen1Id, `Queue Outlet 1 ${suffix}`, `qr-q1-${suffix}`]
    );
    await execQuery(
      `INSERT INTO canteens (id, name, type, description, location, status, qr_token)
       VALUES (?, ?, 'CANTEEN', 'Queue test outlet 2', 'Block Z', 'ACTIVE', ?)`,
      [canteen2Id, `Queue Outlet 2 ${suffix}`, `qr-q2-${suffix}`]
    );

    await execQuery(
      `INSERT INTO canteen_managers (id, user_id, canteen_id) VALUES (?, ?, ?)`,
      [crypto.randomUUID(), manager1Id, canteen1Id]
    );
    await execQuery(
      `INSERT INTO canteen_managers (id, user_id, canteen_id) VALUES (?, ?, ?)`,
      [crypto.randomUUID(), manager2Id, canteen2Id]
    );

    await execQuery(
      `INSERT INTO menu_items (id, canteen_id, name, price, dietary_type, preparation_time, stock_quantity, is_available)
       VALUES (?, ?, 'Masala Poha', 40.00, 'VEG', 6, 50, 1)`,
      [menuItemId, canteen1Id]
    );

    customerToken = signAccessToken({ id: customerId, role: "CUSTOMER" });
    manager1Token = signAccessToken({ id: manager1Id, role: "MANAGER" });
    manager2Token = signAccessToken({ id: manager2Id, role: "MANAGER" });
  });

  afterAll(async () => {
    await execQuery("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE canteen_id IN (?, ?))", [
      canteen1Id,
      canteen2Id,
    ]);
    await execQuery("DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE canteen_id IN (?, ?))", [
      canteen1Id,
      canteen2Id,
    ]);
    await execQuery("DELETE FROM notifications WHERE user_id = ?", [customerId]);
    await execQuery("DELETE FROM wallet_ledger WHERE user_id = ?", [customerId]);
    await execQuery("DELETE FROM orders WHERE canteen_id IN (?, ?)", [
      canteen1Id,
      canteen2Id,
    ]);
    await execQuery("DELETE FROM menu_items WHERE id = ?", [menuItemId]);
    await execQuery("DELETE FROM canteen_managers WHERE user_id IN (?, ?)", [
      manager1Id,
      manager2Id,
    ]);
    await execQuery("DELETE FROM canteens WHERE id IN (?, ?)", [
      canteen1Id,
      canteen2Id,
    ]);
    await execQuery("DELETE FROM users WHERE id IN (?, ?, ?)", [
      customerId,
      manager1Id,
      manager2Id,
    ]);
  });

  it("enforces complete queue-removal lifecycle while preserving Order History, customer orders, and analytics", async () => {
    // 1. Customer places an order (paid via WALLET)
    const placeRes = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: canteen1Id,
        items: [{ menuItemId, quantity: 2 }],
        paymentMethod: "WALLET",
        specialInstructions: "Extra sev",
      });
    expect(placeRes.status).toBe(201);
    completedOrderId = placeRes.body.data.id;
    completedOrderNumber = placeRes.body.data.order_number;
    completedTokenNumber = Number(placeRes.body.data.token_number);

    // Also create a second order that will be REJECTED so Order History includes non-completed historical orders
    const rejCreate = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: canteen1Id,
        items: [{ menuItemId, quantity: 1 }],
        paymentMethod: "CASH",
      });
    expect(rejCreate.status).toBe(201);
    rejectedOrderId = rejCreate.body.data.id;
    const rejRes = await request(app)
      .patch(`/api/v2/manager/orders/${rejectedOrderId}/status`)
      .set("Authorization", `Bearer ${manager1Token}`)
      .send({ status: "REJECTED", rejectionReason: "Closed early" });
    expect(rejRes.status).toBe(200);

    // 2. Order appears in Live Order Queue
    const q1 = await request(app)
      .get("/api/v2/manager/orders")
      .set("Authorization", `Bearer ${manager1Token}`);
    expect(q1.status).toBe(200);
    expect(
      q1.body.data.some((o: { id: string }) => o.id === completedOrderId)
    ).toBe(true);

    // 3. Cannot remove non-completed order from Live Order Queue
    const earlyArchive = await request(app)
      .patch(`/api/v2/manager/orders/${completedOrderId}/archive`)
      .set("Authorization", `Bearer ${manager1Token}`);
    expect(earlyArchive.status).toBe(400);

    // 4. Manager advances order to COMPLETED
    for (const nextStatus of ["ACCEPTED", "PREPARING", "READY", "COMPLETED"]) {
      const sRes = await request(app)
        .patch(`/api/v2/manager/orders/${completedOrderId}/status`)
        .set("Authorization", `Bearer ${manager1Token}`)
        .send({ status: nextStatus });
      expect(sRes.status).toBe(200);
    }

    // 5. Completed order remains visible in Live Order Queue before manual removal
    const qAfterComplete = await request(app)
      .get("/api/v2/manager/orders")
      .set("Authorization", `Bearer ${manager1Token}`);
    expect(qAfterComplete.status).toBe(200);
    expect(
      qAfterComplete.body.data.some(
        (o: { id: string; status: string }) =>
          o.id === completedOrderId && o.status === "COMPLETED"
      )
    ).toBe(true);

    // 6. Another canteen's manager is blocked from archiving (403)
    const crossMgrArchive = await request(app)
      .patch(`/api/v2/manager/orders/${completedOrderId}/archive`)
      .set("Authorization", `Bearer ${manager2Token}`);
    expect(crossMgrArchive.status).toBe(403);

    // 7. Manager manually removes the completed order from Live Order Queue
    const archiveRes = await request(app)
      .patch(`/api/v2/manager/orders/${completedOrderId}/archive`)
      .set("Authorization", `Bearer ${manager1Token}`);
    expect(archiveRes.status).toBe(200);
    expect(Number(archiveRes.body.data.queue_archived)).toBe(1);

    // 8. Order disappears from Live Order Queue immediately
    const qAfterArchive = await request(app)
      .get("/api/v2/manager/orders")
      .set("Authorization", `Bearer ${manager1Token}`);
    expect(qAfterArchive.status).toBe(200);
    expect(
      qAfterArchive.body.data.some(
        (o: { id: string }) => o.id === completedOrderId
      )
    ).toBe(false);

    // 9. Order remains accessible in Order History with full details and search/filters
    const nowLocal = new Date();
    const todayLocal = `${nowLocal.getFullYear()}-${String(
      nowLocal.getMonth() + 1
    ).padStart(2, "0")}-${String(nowLocal.getDate()).padStart(2, "0")}`;
    const histAll = await request(app)
      .get("/api/v2/manager/orders/history")
      .query({
        search: String(completedTokenNumber),
        status: "ARCHIVED",
        startDate: todayLocal,
        endDate: todayLocal,
      })
      .set("Authorization", `Bearer ${manager1Token}`);
    expect(histAll.status).toBe(200);
    const found = histAll.body.data.find(
      (o: { id: string }) => o.id === completedOrderId
    );
    expect(found).toBeTruthy();
    expect(found.order_number).toBe(completedOrderNumber);
    expect(found.customer_name).toBe("History Test Student");
    expect(Number(found.total_amount)).toBe(80);
    expect(Number(found.queue_archived)).toBe(1);
    expect(found.items.length).toBe(1);
    expect(found.items[0].item_name_snapshot).toBe("Masala Poha");

    // Rejected order is also visible in Order History when filtering REJECTED
    const histRej = await request(app)
      .get("/api/v2/manager/orders/history")
      .query({ status: "REJECTED" })
      .set("Authorization", `Bearer ${manager1Token}`);
    expect(histRej.status).toBe(200);
    expect(
      histRej.body.data.some((o: { id: string }) => o.id === rejectedOrderId)
    ).toBe(true);

    // Cross-canteen manager cannot see outlet 1 history
    const mgr2Hist = await request(app)
      .get("/api/v2/manager/orders/history")
      .set("Authorization", `Bearer ${manager2Token}`);
    expect(mgr2Hist.status).toBe(200);
    expect(
      mgr2Hist.body.data.some((o: { id: string }) => o.id === completedOrderId)
    ).toBe(false);

    // 10. Verify DB persistence, Customer history, and Manager analytics remain intact
    const [dbOrder] = await queryRows<RowDataPacket[]>(
      "SELECT status, total_amount, queue_archived, queue_archived_at FROM orders WHERE id = ?",
      [completedOrderId]
    );
    expect(dbOrder.status).toBe("COMPLETED");
    expect(Number(dbOrder.total_amount)).toBe(80);
    expect(Number(dbOrder.queue_archived)).toBe(1);
    expect(dbOrder.queue_archived_at).toBeTruthy();

    const custOrders = await request(app)
      .get("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`);
    expect(custOrders.status).toBe(200);
    expect(
      custOrders.body.data.some(
        (o: { id: string; status: string }) =>
          o.id === completedOrderId && o.status === "COMPLETED"
      )
    ).toBe(true);

    const mgrAnalytics = await request(app)
      .get("/api/v2/manager/analytics")
      .set("Authorization", `Bearer ${manager1Token}`);
    expect(mgrAnalytics.status).toBe(200);
    expect(Number(mgrAnalytics.body.data.summary.completedOrders)).toBe(1);
    expect(Number(mgrAnalytics.body.data.summary.totalRevenue)).toBe(80);
  }, 20000);
});
