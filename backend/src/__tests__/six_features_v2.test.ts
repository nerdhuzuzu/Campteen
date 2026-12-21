import crypto from "node:crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import nodemailer from "nodemailer";
import { app, httpServer } from "../server.js";
import { queryRows, execQuery, withTransaction, ensureV2Schema } from "../config/db.js";
import { setTestNodemailerTransport } from "../services/otp.service.js";
import { deductInventoryForOrder } from "../services/inventory.service.js";
import {
  dispatchOrderPushNotification,
  setCustomPushSenderForTest,
} from "../services/push.service.js";

describe("Campteen — Six Major Features Integration Suite", () => {
  let adminToken = "";
  let customerToken = "";
  let customerUserId = "";
  let managerToken = "";
  let manager2Token = "";

  let establishmentId = "";
  let establishment2Id = "";
  let categoryId = "";
  let menuItemId = "";
  let unusedIngredientId = "";
  let paneerIngredientId = "";
  let order1Id = "";
  let order2Id = "";
  let order3Id = "";

  const capturedOtps: Record<string, string> = {};
  const suffix = `6f${Date.now().toString().slice(-6)}`;
  const customerEmail = `six.cust.${suffix}@gmail.com`;
  const managerEmail = `six.mgr1.${suffix}@campteen.test`;
  const manager2Email = `six.mgr2.${suffix}@campteen.test`;

  beforeAll(async () => {
    await ensureV2Schema();

    const testTransporter = nodemailer.createTransport({ jsonTransport: true });
    const origSend = testTransporter.sendMail.bind(testTransporter);
    testTransporter.sendMail = (async (mailOptions: any) => {
      const info = await origSend(mailOptions);
      const match = String(mailOptions.text || "").match(/VERIFICATION CODE:\s*(\d{6})/);
      if (mailOptions.to && match) {
        capturedOtps[String(mailOptions.to).toLowerCase()] = match[1];
      }
      return info;
    }) as any;
    testTransporter.verify = (async () => true) as any;
    setTestNodemailerTransport(testTransporter);

    // 1. Admin Login
    const adminLogin = await request(app)
      .post("/api/v2/auth/admin/login")
      .send({
        identifier:
          process.env.ADMIN_BOOTSTRAP_EMAIL ||
          process.env.BOOTSTRAP_ADMIN_EMAIL ||
          "admin@campteen.com",
        password:
          process.env.ADMIN_BOOTSTRAP_PASSWORD ||
          process.env.BOOTSTRAP_ADMIN_PASSWORD ||
          "ChangeMeAdmin@2026!",
      });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.data.token;

    // 2. Create two isolated establishments + managers
    const est1 = await request(app)
      .post("/api/v2/admin/establishments")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: `Campteen Kitchen ${suffix}`,
        type: "CANTEEN",
        location: "Block A",
        status: "ACTIVE",
      });
    expect(est1.status).toBe(201);
    establishmentId = est1.body.data.id;

    const est2 = await request(app)
      .post("/api/v2/admin/establishments")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: `Campteen Cafe ${suffix}`,
        type: "CAFE",
        location: "Block B",
        status: "ACTIVE",
      });
    expect(est2.status).toBe(201);
    establishment2Id = est2.body.data.id;

    const mgr1 = await request(app)
      .post("/api/v2/admin/managers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        fullName: "Six Feature Manager One",
        email: managerEmail,
        phone: `+919661${Date.now().toString().slice(-6)}`,
        password: "Manager@2026!",
        canteenId: establishmentId,
      });
    expect(mgr1.status).toBe(201);

    const mgr2 = await request(app)
      .post("/api/v2/admin/managers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        fullName: "Six Feature Manager Two",
        email: manager2Email,
        phone: `+919662${Date.now().toString().slice(-6)}`,
        password: "Manager@2026!",
        canteenId: establishment2Id,
      });
    expect(mgr2.status).toBe(201);

    const mgr1Login = await request(app)
      .post("/api/v2/auth/manager/login")
      .send({ identifier: managerEmail, password: "Manager@2026!" });
    expect(mgr1Login.status).toBe(200);
    managerToken = mgr1Login.body.data.token;

    const mgr2Login = await request(app)
      .post("/api/v2/auth/manager/login")
      .send({ identifier: manager2Email, password: "Manager@2026!" });
    expect(mgr2Login.status).toBe(200);
    manager2Token = mgr2Login.body.data.token;

    // 3. Register Customer via Email OTP
    const otpSend = await request(app)
      .post("/api/v2/auth/customer/send-otp")
      .send({ target: customerEmail, channel: "EMAIL", purpose: "SIGNUP" });
    expect(otpSend.status).toBe(200);
    const otp = capturedOtps[customerEmail.toLowerCase()];
    expect(otp).toMatch(/^\d{6}$/);

    const otpVerify = await request(app)
      .post("/api/v2/auth/customer/verify-otp")
      .send({ target: customerEmail, otp, purpose: "SIGNUP" });
    expect(otpVerify.status).toBe(200);

    const custReg = await request(app)
      .post("/api/v2/auth/customer/register")
      .send({
        fullName: "Campteen Feature Tester",
        channel: "EMAIL",
        email: customerEmail,
        otp,
        password: "Customer@2026!",
        confirmPassword: "Customer@2026!",
      });
    expect(custReg.status).toBe(201);
    customerToken = custReg.body.data.token;
    customerUserId = custReg.body.data.user.id;

    // 4. Create category & menu item in Canteen 1
    const cat = await request(app)
      .post("/api/v2/manager/categories")
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ name: "Hot Meals", sortOrder: 1 });
    expect(cat.status).toBe(201);
    categoryId = cat.body.data.id;

    const dish = await request(app)
      .post("/api/v2/manager/menu")
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        name: "Tawa Paneer Roll",
        description: "Grilled paneer wrap",
        price: 100,
        categoryId,
        dietaryType: "VEG",
        preparationTime: 8,
        stockQuantity: 30,
        isAvailable: true,
      });
    expect(dish.status).toBe(201);
    menuItemId = dish.body.data.id;
  });

  afterAll(async () => {
    setTestNodemailerTransport(null);
    setCustomPushSenderForTest(null);

    const canteenIds = [establishmentId, establishment2Id].filter(Boolean);
    const orderIds = [order1Id, order2Id, order3Id].filter(Boolean);
    const emails = [customerEmail, managerEmail, manager2Email];

    if (orderIds.length > 0) {
      const oph = orderIds.map(() => "?").join(",");
      await execQuery(`DELETE FROM push_notification_logs WHERE order_id IN (${oph})`, orderIds);
      await execQuery(`DELETE FROM order_inventory_deductions WHERE order_id IN (${oph})`, orderIds);
      await execQuery(`DELETE FROM reviews WHERE order_id IN (${oph})`, orderIds);
      await execQuery(`DELETE FROM payments WHERE order_id IN (${oph})`, orderIds);
      await execQuery(`DELETE FROM order_items WHERE order_id IN (${oph})`, orderIds);
      await execQuery(`DELETE FROM orders WHERE id IN (${oph})`, orderIds);
    }

    if (canteenIds.length > 0) {
      const ph = canteenIds.map(() => "?").join(",");
      await execQuery(`DELETE FROM reviews WHERE canteen_id IN (${ph})`, canteenIds);
      await execQuery(`DELETE FROM menu_item_recipes WHERE canteen_id IN (${ph})`, canteenIds);
      await execQuery(`DELETE FROM inventory_movements WHERE canteen_id IN (${ph})`, canteenIds);
      await execQuery(`DELETE FROM inventory WHERE canteen_id IN (${ph})`, canteenIds);
      await execQuery(`DELETE FROM menu_items WHERE canteen_id IN (${ph})`, canteenIds);
      await execQuery(`DELETE FROM menu_categories WHERE canteen_id IN (${ph})`, canteenIds);
      await execQuery(`DELETE FROM audit_logs WHERE canteen_id IN (${ph})`, canteenIds);
      await execQuery(`DELETE FROM canteens WHERE id IN (${ph})`, canteenIds);
    }

    if (customerUserId) {
      await execQuery(`DELETE FROM notifications WHERE user_id = ?`, [customerUserId]);
      await execQuery(`DELETE FROM push_subscriptions WHERE user_id = ?`, [customerUserId]);
      await execQuery(`DELETE FROM customer_preferences WHERE user_id = ?`, [customerUserId]);
      await execQuery(`DELETE FROM wallet_ledger WHERE user_id = ?`, [customerUserId]);
    }

    const eph = emails.map(() => "?").join(",");
    await execQuery(
      `DELETE s FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email IN (${eph})`,
      emails
    );
    await execQuery(`DELETE FROM users WHERE email IN (${eph})`, emails);

    httpServer.close();
  });

  // =========================================================================
  // FEATURE 3: SMART INVENTORY CRUD, RECIPES, IDEMPOTENCY & AUTO-UNAVAILABLE
  // =========================================================================
  it("supports ingredient CRUD, recipe mapping, atomic idempotent deduction, wastage/expiry tracking & auto menu availability sync", async () => {
    // 1. Add Paneer Block & an unused Mint Chutney item
    const addPaneer = await request(app)
      .post("/api/v2/manager/inventory")
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        itemName: "Malai Paneer",
        unit: "kg",
        quantity: 5,
        minThreshold: 2,
        unitCost: 400,
      });
    expect(addPaneer.status).toBe(201);
    paneerIngredientId = addPaneer.body.data.id;

    const addUnused = await request(app)
      .post("/api/v2/manager/inventory")
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        itemName: "Temp Herb",
        unit: "kg",
        quantity: 2,
        minThreshold: 0.5,
        unitCost: 50,
      });
    expect(addUnused.status).toBe(201);
    unusedIngredientId = addUnused.body.data.id;

    // 2. Edit & Delete ingredient
    const editRes = await request(app)
      .put(`/api/v2/manager/inventory/${paneerIngredientId}`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        itemName: "Malai Paneer Block",
        unit: "kg",
        minThreshold: 2,
        unitCost: 450,
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.item_name).toBe("Malai Paneer Block");

    const delRes = await request(app)
      .delete(`/api/v2/manager/inventory/${unusedIngredientId}`)
      .set("Authorization", `Bearer ${managerToken}`);
    expect(delRes.status).toBe(200);

    // 3. Canteen isolation: Manager 2 cannot edit Canteen 1 ingredient
    const crossEdit = await request(app)
      .put(`/api/v2/manager/inventory/${paneerIngredientId}`)
      .set("Authorization", `Bearer ${manager2Token}`)
      .send({
        itemName: "Hijack",
        unit: "kg",
        minThreshold: 1,
        unitCost: 1,
      });
    expect(crossEdit.status).toBe(404);

    // 4. Map Recipe: 1x Tawa Paneer Roll consumes 2.0 kg Malai Paneer Block
    const recRes = await request(app)
      .put(`/api/v2/manager/recipes/${menuItemId}`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        ingredients: [{ inventoryId: paneerIngredientId, quantityRequired: 2 }],
      });
    expect(recRes.status).toBe(200);
    expect(recRes.body.data.length).toBe(1);

    // 5. Place Order #1 (qty = 1) & Order #2 (qty = 1)
    const ord1 = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: establishmentId,
        paymentMethod: "CASH",
        specialInstructions: "Extra spicy",
        items: [{ menuItemId, quantity: 1 }],
      });
    expect(ord1.status).toBe(201);
    order1Id = ord1.body.data.id;
    expect(ord1.body.data.token_number).toBe(101);
    expect(ord1.body.data.pickupToken).toBe("101");

    const ord2 = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: establishmentId,
        paymentMethod: "CASH",
        items: [{ menuItemId, quantity: 1 }],
      });
    expect(ord2.status).toBe(201);
    order2Id = ord2.body.data.id;
    expect(ord2.body.data.token_number).toBe(102);
    expect(ord2.body.data.pickupToken).toBe("102");

    // 6. Manager accepts Order #1 -> deducts 2 kg (5 -> 3 kg remaining)
    const accept1 = await request(app)
      .patch(`/api/v2/manager/orders/${order1Id}/status`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ status: "ACCEPTED" });
    expect(accept1.status).toBe(200);

    const [invAfter1] = await queryRows<any[]>(
      "SELECT quantity FROM inventory WHERE id = ?",
      [paneerIngredientId]
    );
    expect(Number(invAfter1.quantity)).toBe(3);

    // 7. Re-invoking deduction on Order #1 is idempotent (does NOT deduct twice!)
    const dupDeduct = await withTransaction((conn) =>
      deductInventoryForOrder(conn, {
        orderId: order1Id,
        orderNumber: ord1.body.data.order_number,
        canteenId: establishmentId,
        actorUserId: null,
      })
    );
    expect(dupDeduct.alreadyDeducted).toBe(true);

    // 8. Accept Order #2 -> deducts 2 kg (3 -> 1 kg remaining < 2 kg required) -> auto-marks dish unavailable!
    const accept2 = await request(app)
      .patch(`/api/v2/manager/orders/${order2Id}/status`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ status: "ACCEPTED" });
    expect(accept2.status).toBe(200);

    const [dishAfterDeplete] = await queryRows<any[]>(
      "SELECT is_available FROM menu_items WHERE id = ?",
      [menuItemId]
    );
    expect(Number(dishAfterDeplete.is_available)).toBe(0);

    // 9. Log WASTAGE movement (0.5 kg) & RESTOCK movement (+10 kg) -> dish auto-re-enabled!
    const wasteRes = await request(app)
      .post(`/api/v2/manager/inventory/${paneerIngredientId}/movement`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        movementType: "WASTAGE",
        quantity: 0.5,
        reason: "Counter spoilage",
      });
    expect(wasteRes.status).toBe(200);
    expect(Number(wasteRes.body.data.quantity)).toBe(0.5);

    const restockRes = await request(app)
      .post(`/api/v2/manager/inventory/${paneerIngredientId}/movement`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({
        movementType: "RESTOCK",
        quantity: 10,
        reason: "Fresh morning batch",
      });
    expect(restockRes.status).toBe(200);
    expect(Number(restockRes.body.data.quantity)).toBe(10.5);

    const [dishAfterRestock] = await queryRows<any[]>(
      "SELECT is_available FROM menu_items WHERE id = ?",
      [menuItemId]
    );
    expect(Number(dishAfterRestock.is_available)).toBe(1);
  });

  // =========================================================================
  // FEATURE 1 & 2: KITCHEN DISPLAY SYSTEM (KDS) & LIVE PICKUP TOKEN BOARD
  // =========================================================================
  it("drives KDS priority queue, public token pickup board (hiding completed orders), and rejects cross-canteen actions", async () => {
    // 1. KDS View shows Order #1 and #2 with elapsed time & token
    const kdsRes = await request(app)
      .get("/api/v2/manager/orders?view=kds")
      .set("Authorization", `Bearer ${managerToken}`);
    expect(kdsRes.status).toBe(200);
    expect(kdsRes.body.data.length).toBeGreaterThanOrEqual(2);
    expect(kdsRes.body.data[0]).toHaveProperty("pickup_token");
    expect(kdsRes.body.data[0]).toHaveProperty("elapsed_minutes");
    expect(kdsRes.body.data[0]).toHaveProperty("is_delayed");

    // 2. Manager 2 cannot view or modify Manager 1's order
    const crossUpdate = await request(app)
      .patch(`/api/v2/manager/orders/${order1Id}/status`)
      .set("Authorization", `Bearer ${manager2Token}`)
      .send({ status: "READY" });
    expect(crossUpdate.status).toBe(403);

    // 3. Move Order #1 -> PREPARING -> READY
    const prep1 = await request(app)
      .patch(`/api/v2/manager/orders/${order1Id}/status`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ status: "PREPARING" });
    expect(prep1.status).toBe(200);

    const ready1 = await request(app)
      .patch(`/api/v2/manager/orders/${order1Id}/status`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ status: "READY" });
    expect(ready1.status).toBe(200);

    // 4. Public pickup board lists 101 under Ready and 102 under Preparing/Accepted
    const pickupBefore = await request(app).get(
      `/api/v2/public/pickup/${establishmentId}`
    );
    expect(pickupBefore.status).toBe(200);
    const readyTokens = pickupBefore.body.data.readyOrders.map(
      (o: any) => o.pickupToken
    );
    expect(readyTokens).toContain("101");

    // 5. Complete Order #1 -> removed from public pickup display!
    const complete1 = await request(app)
      .patch(`/api/v2/manager/orders/${order1Id}/status`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ status: "COMPLETED" });
    expect(complete1.status).toBe(200);

    const pickupAfter = await request(app).get(
      `/api/v2/public/pickup/${establishmentId}`
    );
    const activeTokensAfter = [
      ...pickupAfter.body.data.readyOrders,
      ...pickupAfter.body.data.preparingOrders,
    ].map((o: any) => o.pickupToken);
    expect(activeTokensAfter).not.toContain("101");
    expect(activeTokensAfter).toContain("102");

    // 6. Cancel Order #2 via KDS CANCELLED status
    const cancel2 = await request(app)
      .patch(`/api/v2/manager/orders/${order2Id}/status`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ status: "CANCELLED", rejectionReason: "Customer requested cancel" });
    expect(cancel2.status).toBe(200);
    expect(cancel2.body.data.status).toBe("CANCELLED");
  });

  // =========================================================================
  // FEATURE 4: BROWSER WEB PUSH SUBSCRIPTIONS, DEDUPE & STALE CLEANUP
  // =========================================================================
  it("manages Web Push VAPID keys, subscriptions, preference toggles, duplicate suppression, and 410 subscription cleanup", async () => {
    const vapidRes = await request(app).get("/api/v2/public/push/vapid-key");
    expect(vapidRes.status).toBe(200);
    expect(vapidRes.body.data.publicKey).toBeTruthy();

    const subEndpoint = `https://push.example.test/sub/${suffix}`;
    const subRes = await request(app)
      .post("/api/v2/customer/push/subscribe")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        endpoint: subEndpoint,
        keys: { p256dh: "test-p256dh-key-123456", auth: "test-auth-key-123456" },
      });
    expect(subRes.status).toBe(201);

    const statusRes = await request(app)
      .get("/api/v2/customer/push/status")
      .set("Authorization", `Bearer ${customerToken}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.enabled).toBe(true);
    expect(statusRes.body.data.activeSubscriptionsCount).toBe(1);

    // Intercept outgoing Web Push dispatches
    const pushedPayloads: any[] = [];
    setCustomPushSenderForTest(async (_sub, payloadJson) => {
      pushedPayloads.push(JSON.parse(payloadJson));
    });

    const firstPush = await dispatchOrderPushNotification({
      userId: customerUserId,
      orderId: order1Id,
      orderNumber: "ORD-TEST-1",
      pickupToken: "#001",
      canteenName: "Campteen Kitchen",
      status: "READY",
    });
    expect(firstPush.sentCount).toBe(1);
    expect(pushedPayloads.length).toBe(1);

    // Duplicate event for same (orderId, status) must be suppressed
    const dupPush = await dispatchOrderPushNotification({
      userId: customerUserId,
      orderId: order1Id,
      orderNumber: "ORD-TEST-1",
      pickupToken: "#001",
      canteenName: "Campteen Kitchen",
      status: "READY",
    });
    expect(dupPush.skippedDuplicate).toBe(true);
    expect(pushedPayloads.length).toBe(1);

    // Turning off customer preference skips push notifications
    const prefOff = await request(app)
      .patch("/api/v2/customer/push/preferences")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ enabled: false });
    expect(prefOff.status).toBe(200);
    expect(prefOff.body.data.enabled).toBe(false);

    const skippedOff = await dispatchOrderPushNotification({
      userId: customerUserId,
      orderId: order1Id,
      orderNumber: "ORD-TEST-1",
      pickupToken: "#001",
      canteenName: "Campteen Kitchen",
      status: "COMPLETED",
    });
    expect(skippedOff.skippedDisabled).toBe(true);

    // Re-enable preference and simulate 410 Gone subscription cleanup
    await request(app)
      .patch("/api/v2/customer/push/preferences")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ enabled: true });

    setCustomPushSenderForTest(async () => {
      const err: any = new Error("Subscription gone");
      err.statusCode = 410;
      throw err;
    });

    const goneRes = await dispatchOrderPushNotification({
      userId: customerUserId,
      orderId: order1Id,
      orderNumber: "ORD-TEST-1",
      pickupToken: "#001",
      canteenName: "Campteen Kitchen",
      status: "COMPLETED",
    });
    expect(goneRes.removedCount).toBe(1);

    const statusAfter410 = await request(app)
      .get("/api/v2/customer/push/status")
      .set("Authorization", `Bearer ${customerToken}`);
    expect(statusAfter410.body.data.activeSubscriptionsCount).toBe(0);
    setCustomPushSenderForTest(null);
  });

  // =========================================================================
  // FEATURE 5: RATINGS & REVIEWS ELIGIBILITY, EDIT/DELETE, REPLY & MODERATION
  // =========================================================================
  it("enforces completed-order eligibility, duplicate prevention, edit/delete, canteen rating, manager reply, and admin moderation", async () => {
    // Order #3 stays PLACED (incomplete) — review MUST be rejected 403
    const ord3 = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: establishmentId,
        paymentMethod: "CASH",
        items: [{ menuItemId, quantity: 1 }],
      });
    expect(ord3.status).toBe(201);
    order3Id = ord3.body.data.id;

    const blockedRev = await request(app)
      .post("/api/v2/customer/reviews")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId: order3Id,
        canteenId: establishmentId,
        menuItemId,
        targetType: "MENU_ITEM",
        rating: 5,
        comment: "Trying to review before pickup",
      });
    expect(blockedRev.status).toBe(403);

    // Order #1 is COMPLETED -> Dish review & Canteen experience review succeed
    const dishRev = await request(app)
      .post("/api/v2/customer/reviews")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId: order1Id,
        canteenId: establishmentId,
        menuItemId,
        targetType: "MENU_ITEM",
        rating: 5,
        comment: "Hot and well packed",
      });
    expect(dishRev.status).toBe(201);
    const dishRevId = dishRev.body.data.id;

    // Duplicate review on same order dish -> 409
    const dupDishRev = await request(app)
      .post("/api/v2/customer/reviews")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId: order1Id,
        canteenId: establishmentId,
        menuItemId,
        targetType: "MENU_ITEM",
        rating: 4,
        comment: "Duplicate attempt",
      });
    expect(dupDishRev.status).toBe(409);

    const canteenRev = await request(app)
      .post("/api/v2/customer/reviews")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderId: order1Id,
        canteenId: establishmentId,
        targetType: "CANTEEN",
        rating: 4,
        comment: "Clean pickup counter",
      });
    expect(canteenRev.status).toBe(201);
    const canteenRevId = canteenRev.body.data.id;

    // Edit own review
    const editRev = await request(app)
      .put(`/api/v2/customer/reviews/${dishRevId}`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ rating: 4, comment: "Updated taste feedback" });
    expect(editRev.status).toBe(200);
    expect(Number(editRev.body.data.rating)).toBe(4);

    // Manager views reviews and posts official reply
    const mgrRevs = await request(app)
      .get("/api/v2/manager/reviews")
      .set("Authorization", `Bearer ${managerToken}`);
    expect(mgrRevs.status).toBe(200);
    expect(mgrRevs.body.data.length).toBeGreaterThanOrEqual(2);

    const replyRes = await request(app)
      .post(`/api/v2/manager/reviews/${dishRevId}/reply`)
      .set("Authorization", `Bearer ${managerToken}`)
      .send({ reply: "Glad you liked it! Thanks for visiting Campteen." });
    expect(replyRes.status).toBe(200);

    // Manager 2 isolation check on replying
    const crossReply = await request(app)
      .post(`/api/v2/manager/reviews/${dishRevId}/reply`)
      .set("Authorization", `Bearer ${manager2Token}`)
      .send({ reply: "Cross canteen spam" });
    expect(crossReply.status).toBe(403);

    // Admin hides the dish review -> public avg_rating recalculates
    const hideRes = await request(app)
      .patch(`/api/v2/admin/reviews/${dishRevId}/moderate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "HIDDEN", moderationNote: "Flagged in audit check" });
    expect(hideRes.status).toBe(200);

    const pubDishRevs = await request(app).get(
      `/api/v2/public/menu/${menuItemId}/reviews`
    );
    expect(pubDishRevs.status).toBe(200);
    expect(pubDishRevs.body.data.totalReviews).toBe(0);

    // Customer deletes own canteen review
    const delCanteenRev = await request(app)
      .delete(`/api/v2/customer/reviews/${canteenRevId}`)
      .set("Authorization", `Bearer ${customerToken}`);
    expect(delCanteenRev.status).toBe(200);
  });

  // =========================================================================
  // FEATURE 6: MANAGER & ADMIN ADVANCED ANALYTICS ACCURACY
  // =========================================================================
  it("computes real MySQL consumption/wastage costs, estimated gross profit, peak hours, and cross-canteen admin reports", async () => {
    // Re-show dish review briefly or inspect wastage + revenue numbers cleanly
    const mgrAna = await request(app)
      .get("/api/v2/manager/analytics?period=daily")
      .set("Authorization", `Bearer ${managerToken}`);
    expect(mgrAna.status).toBe(200);
    const mSum = mgrAna.body.data.summary;
    // Order #1 (COMPLETED, Rs 100) + Order #3 (PLACED, Rs 100) -> 200 revenue (Order #2 was CANCELLED)
    expect(Number(mSum.todayOrders)).toBe(3);
    expect(Number(mSum.cancelledOrders)).toBe(1);
    expect(Number(mSum.completedOrders)).toBe(1);
    expect(mSum.hasCostData).toBe(true);
    expect(Number(mSum.consumedQty)).toBe(4);
    expect(Number(mSum.spoilageQty)).toBe(0.5);
    expect(Number(mSum.consumptionCost)).toBe(1800);
    expect(Number(mSum.wastageCost)).toBe(225);
    expect(Number(mSum.estimatedExpenses)).toBe(2025);
    expect(mgrAna.body.data.wastageBreakdown.length).toBeGreaterThanOrEqual(1);
    expect(mgrAna.body.data.peakHours.length).toBeGreaterThanOrEqual(1);

    const admAna = await request(app)
      .get("/api/v2/admin/overview?period=daily")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(admAna.status).toBe(200);
    expect(Array.isArray(admAna.body.data.categoryPerformance)).toBe(true);
    expect(Array.isArray(admAna.body.data.dailyStatusTrends)).toBe(true);
    expect(Array.isArray(admAna.body.data.ratingsByCanteen)).toBe(true);
    expect(Array.isArray(admAna.body.data.inventoryWastageByCanteen)).toBe(true);

    const iwRow = admAna.body.data.inventoryWastageByCanteen.find(
      (r: any) => r.canteenId === establishmentId
    );
    expect(iwRow).toBeTruthy();
    expect(Number(iwRow.wastageCost)).toBe(225);
    expect(Number(iwRow.consumptionCost)).toBe(1800);
  });
});
