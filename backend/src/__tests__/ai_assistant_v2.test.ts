import { describe, it, expect, beforeAll, afterAll } from "vitest";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import request from "supertest";
import type { RowDataPacket } from "mysql2/promise";
import { app } from "../server.js";
import { ensureV2Schema, execQuery, queryRows } from "../config/db.js";
import { signAccessToken } from "../middleware/auth.js";

describe("Campteen AI Canteen Assistant & Unified Cart Suite", () => {
  const suffix = Date.now().toString().slice(-6);
  const customerEmail = `ai.cust.${suffix}@gmail.com`;
  const customerId = crypto.randomUUID();
  const canteen1Id = crypto.randomUUID();
  const canteen2Id = crypto.randomUUID();

  let customerToken = "";

  // Canteen 1 menu items
  const chickenRollId = crypto.randomUUID(); // ₹15 NON_VEG (cheapest overall in canteen 1)
  const teaId = crypto.randomUUID(); // ₹20 VEG (cheapest VEG)
  const samosaId = crypto.randomUUID(); // ₹30 VEG
  const friesId = crypto.randomUUID(); // ₹45 VEG
  const vegSandwichId = crypto.randomUUID(); // ₹60 VEG
  const coldCoffeeId = crypto.randomUUID(); // ₹70 VEG
  const vegBurgerId = crypto.randomUUID(); // ₹85 VEG (ambiguous "burger")
  const paneerBurgerId = crypto.randomUUID(); // ₹95 VEG (ambiguous "burger")
  const soldOutBrownieId = crypto.randomUUID(); // ₹40 VEG unavailable

  // Canteen 2 menu item (for incompatible canteen tests)
  const canteen2PastaId = crypto.randomUUID(); // ₹120 VEG

  beforeAll(async () => {
    await ensureV2Schema();
    const passHash = await bcrypt.hash("AiTest@2026!", 8);

    await execQuery(
      `INSERT INTO users (id, role_id, full_name, email, password_hash, email_verified, status, wallet_balance)
       VALUES (?, 1, 'AI Assistant Test Student', ?, ?, 1, 'ACTIVE', 500.00)`,
      [customerId, customerEmail, passHash]
    );
    customerToken = signAccessToken({ id: customerId, role: "CUSTOMER" });

    await execQuery(
      `INSERT INTO canteens (id, name, type, description, location, status, qr_token)
       VALUES (?, 'AI Test Main Canteen', 'CANTEEN', 'Primary test canteen', 'Block A', 'ACTIVE', ?)`,
      [canteen1Id, `ai-c1-${suffix}`]
    );
    await execQuery(
      `INSERT INTO canteens (id, name, type, description, location, status, qr_token)
       VALUES (?, 'AI Test North Cafe', 'CAFE', 'Secondary cafe', 'Block B', 'ACTIVE', ?)`,
      [canteen2Id, `ai-c2-${suffix}`]
    );

    const dishes = [
      [chickenRollId, canteen1Id, "Egg Chicken Roll", "Spicy chicken snack", 15.0, "NON_VEG", 8, 25, 1, 12],
      [teaId, canteen1Id, "Masala Tea", "Hot spiced chai", 20.0, "VEG", 4, 40, 1, 35],
      [samosaId, canteen1Id, "Punjabi Samosa", "Crispy potato samosa", 30.0, "VEG", 5, 30, 1, 40],
      [friesId, canteen1Id, "Peri Peri Fries", "Crispy fries", 45.0, "VEG", 7, 25, 1, 22],
      [vegSandwichId, canteen1Id, "Bombay Veg Sandwich", "Fresh grilled veg sandwich", 60.0, "VEG", 9, 20, 1, 18],
      [coldCoffeeId, canteen1Id, "Cold Coffee", "Chilled cafe coffee", 70.0, "VEG", 5, 20, 1, 28],
      [vegBurgerId, canteen1Id, "Classic Veg Burger", "Crispy herb burger", 85.0, "VEG", 10, 15, 1, 14],
      [paneerBurgerId, canteen1Id, "Paneer Tikka Burger", "Spicy paneer burger", 95.0, "VEG", 12, 15, 1, 10],
      [soldOutBrownieId, canteen1Id, "Fudge Brownie", "Chocolate brownie", 40.0, "VEG", 5, 0, 0, 5],
      [canteen2PastaId, canteen2Id, "Alfredo Pasta", "Creamy pasta bowl", 120.0, "VEG", 12, 15, 1, 11],
    ];

    for (const [id, cId, name, desc, price, diet, prep, stock, avail, orders] of dishes) {
      await execQuery(
        `INSERT INTO menu_items
         (id, canteen_id, name, description, price, dietary_type, preparation_time, stock_quantity, is_available, total_orders)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, cId, name, desc, price, diet, prep, stock, avail, orders]
      );
    }
  });

  afterAll(async () => {
    await execQuery("DELETE FROM cart_operation_logs WHERE user_id = ?", [customerId]);
    await execQuery("DELETE FROM customer_cart_items WHERE user_id = ?", [customerId]);
    await execQuery("DELETE FROM ai_conversation_sessions WHERE user_id = ?", [customerId]);
    await execQuery("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE customer_id = ?)", [customerId]);
    await execQuery("DELETE FROM payments WHERE user_id = ?", [customerId]);
    await execQuery("DELETE FROM orders WHERE customer_id = ?", [customerId]);
    await execQuery("DELETE FROM menu_items WHERE canteen_id IN (?, ?)", [canteen1Id, canteen2Id]);
    await execQuery("DELETE FROM canteens WHERE id IN (?, ?)", [canteen1Id, canteen2Id]);
    await execQuery("DELETE FROM users WHERE id = ?", [customerId]);
  });

  async function askAi(
    message: string,
    opts?: {
      selectedCanteenId?: string | null;
      sessionKey?: string;
      idempotencyKey?: string;
    }
  ) {
    return request(app)
      .post("/api/v2/ai/chat")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        message,
        selectedCanteenId:
          opts?.selectedCanteenId !== undefined ? opts.selectedCanteenId : canteen1Id,
        sessionKey: opts?.sessionKey || "default",
        idempotencyKey: opts?.idempotencyKey,
      });
  }

  it("1. Answers 'What's the cheapest item?' with a single lowest-priced item (not whole menu)", async () => {
    const res = await askAi("What's the cheapest item?");
    expect(res.status).toBe(200);
    expect(res.body.data.intent).toBe("CHEAPEST_ITEM");
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].id).toBe(chickenRollId);
    expect(res.body.data.items[0].price).toBe(15);
    expect(res.body.data.response).toContain("Egg Chicken Roll");
    expect(res.body.data.response).toContain("₹15");
  });

  it("2. Answers 'What is the cheapest vegetarian item?' strictly filtering VEG dishes", async () => {
    const res = await askAi("What is the cheapest vegetarian item?");
    expect(res.status).toBe(200);
    expect(res.body.data.intent).toBe("CHEAPEST_ITEM");
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].id).toBe(teaId);
    expect(res.body.data.items[0].dietaryType).toBe("VEG");
    expect(res.body.data.items[0].price).toBe(20);
  });

  it("3. Answers 'Show items under ₹50.' with only dishes <= ₹50 and at most 5 items", async () => {
    const res = await askAi("Show items under ₹50.");
    expect(res.status).toBe(200);
    expect(res.body.data.intent).toBe("PRICE_FILTER");
    expect(res.body.data.items.length).toBeGreaterThanOrEqual(3);
    expect(res.body.data.items.length).toBeLessThanOrEqual(5);
    for (const item of res.body.data.items) {
      expect(Number(item.price)).toBeLessThanOrEqual(50);
    }
  });

  it("4. Recommends meals under ₹100 from live MySQL records", async () => {
    const res = await askAi("Suggest a meal under ₹100.");
    expect(res.status).toBe(200);
    expect(res.body.data.intent).toBe("FOOD_RECOMMENDATION");
    expect(res.body.data.items.length).toBeGreaterThan(0);
    expect(res.body.data.items.length).toBeLessThanOrEqual(5);
    for (const item of res.body.data.items) {
      expect(Number(item.price)).toBeLessThanOrEqual(100);
    }
  });

  it("5. Adds multiple items atomically ('Add 2 samosas and 1 tea.') and persists to MySQL", async () => {
    const res = await askAi("Add 2 samosas and 1 tea.");
    expect(res.status).toBe(200);
    expect(res.body.data.intent).toBe("ADD_MULTIPLE_ITEMS");
    expect(res.body.data.cartUpdated).toBe(true);
    expect(res.body.data.cart.items).toHaveLength(2);

    const dbRows = await queryRows<RowDataPacket[]>(
      "SELECT menu_item_id, quantity FROM customer_cart_items WHERE user_id = ?",
      [customerId]
    );
    const map = new Map(dbRows.map((r) => [String(r.menu_item_id), Number(r.quantity)]));
    expect(map.get(samosaId)).toBe(2);
    expect(map.get(teaId)).toBe(1);
  });

  it("6. Adds comma-and-conjunction list ('Add a sandwich, fries and cold coffee.')", async () => {
    const res = await askAi("Add a sandwich, fries and cold coffee.");
    expect(res.status).toBe(200);
    expect(res.body.data.intent).toBe("ADD_MULTIPLE_ITEMS");
    expect(res.body.data.cartUpdated).toBe(true);

    const dbRows = await queryRows<RowDataPacket[]>(
      "SELECT menu_item_id, quantity FROM customer_cart_items WHERE user_id = ?",
      [customerId]
    );
    const map = new Map(dbRows.map((r) => [String(r.menu_item_id), Number(r.quantity)]));
    expect(map.get(vegSandwichId)).toBe(1);
    expect(map.get(friesId)).toBe(1);
    expect(map.get(coldCoffeeId)).toBe(1);
  });

  it("7. Increments existing item quantity ('Add 3 teas.') accurately", async () => {
    const res = await askAi("Add 3 teas.");
    expect(res.status).toBe(200);
    expect(res.body.data.intent).toBe("ADD_TO_CART");
    expect(res.body.data.cartUpdated).toBe(true);

    const [row] = await queryRows<RowDataPacket[]>(
      "SELECT quantity FROM customer_cart_items WHERE user_id = ? AND menu_item_id = ?",
      [customerId, teaId]
    );
    // 1 tea from scenario 5 + 3 teas = 4
    expect(Number(row.quantity)).toBe(4);
  });

  it("8. Updates exact item quantity ('Increase samosa quantity to 4.')", async () => {
    const res = await askAi("Increase samosa quantity to 4.");
    expect(res.status).toBe(200);
    expect(res.body.data.intent).toBe("UPDATE_QUANTITY");
    expect(res.body.data.cartUpdated).toBe(true);

    const [row] = await queryRows<RowDataPacket[]>(
      "SELECT quantity FROM customer_cart_items WHERE user_id = ? AND menu_item_id = ?",
      [customerId, samosaId]
    );
    expect(Number(row.quantity)).toBe(4);
  });

  it("9. Removes an item ('Remove cold coffee.') while keeping remaining items", async () => {
    const res = await askAi("Remove cold coffee.");
    expect(res.status).toBe(200);
    expect(res.body.data.intent).toBe("REMOVE_FROM_CART");
    expect(res.body.data.cartUpdated).toBe(true);

    const dbRows = await queryRows<RowDataPacket[]>(
      "SELECT menu_item_id FROM customer_cart_items WHERE user_id = ?",
      [customerId]
    );
    expect(dbRows.some((r) => r.menu_item_id === coldCoffeeId)).toBe(false);
    expect(dbRows.length).toBeGreaterThanOrEqual(3);
  });

  it("10. Summarizes live cart ('What's in my cart?') with accurate server totals", async () => {
    const res = await askAi("What's in my cart?");
    expect(res.status).toBe(200);
    expect(res.body.data.intent).toBe("VIEW_CART");
    // Expected items: 4x Masala Tea (80), 4x Samosa (120), 1x Sandwich (60), 1x Fries (45) => subtotal = 305
    expect(res.body.data.cart.subtotal).toBe(305);
    expect(res.body.data.cart.taxAmount).toBe(0);
    expect(res.body.data.cart.totalAmount).toBe(305);
    expect(res.body.data.response).toContain("305");
  });

  it("11. Resolves conversational follow-up ('Add the second one' & 'Add two more of the item you recommended.')", async () => {
    const ctxSession = `ctx-${suffix}`;
    const recRes = await askAi("Show items under ₹50.", { sessionKey: ctxSession });
    expect(recRes.body.data.items.length).toBeGreaterThanOrEqual(2);
    const secondItem = recRes.body.data.items[1];

    const pickRes = await askAi("Add the second one.", { sessionKey: ctxSession });
    expect(pickRes.status).toBe(200);
    expect(pickRes.body.data.cartUpdated).toBe(true);

    const [afterPick] = await queryRows<RowDataPacket[]>(
      "SELECT quantity FROM customer_cart_items WHERE user_id = ? AND menu_item_id = ?",
      [customerId, secondItem.id]
    );
    const qtyAfterSecondPick = Number(afterPick.quantity);

    const moreRes = await askAi("Add two more of the item you recommended.", {
      sessionKey: ctxSession,
    });
    expect(moreRes.status).toBe(200);
    expect(moreRes.body.data.cartUpdated).toBe(true);

    const [afterMore] = await queryRows<RowDataPacket[]>(
      "SELECT quantity FROM customer_cart_items WHERE user_id = ? AND menu_item_id = ?",
      [customerId, secondItem.id]
    );
    expect(Number(afterMore.quantity)).toBe(qtyAfterSecondPick + 2);
  });

  it("12. Rejects adding an unavailable/sold-out item without mutating cart", async () => {
    const beforeRows = await queryRows<RowDataPacket[]>(
      "SELECT menu_item_id, quantity FROM customer_cart_items WHERE user_id = ?",
      [customerId]
    );

    const res = await askAi("Add 1 fudge brownie.");
    expect(res.status).toBe(200);
    expect(res.body.data.cartUpdated).toBe(false);
    expect(res.body.data.errorCode).toBe("ITEM_UNAVAILABLE");
    expect(res.body.data.response.toLowerCase()).toContain("unavailable");

    const afterRows = await queryRows<RowDataPacket[]>(
      "SELECT menu_item_id, quantity FROM customer_cart_items WHERE user_id = ?",
      [customerId]
    );
    expect(afterRows).toEqual(beforeRows);
  });

  it("13. Requests clarification for ambiguous item name ('Add 1 burger.') without mutating cart", async () => {
    const res = await askAi("Add 1 burger.");
    expect(res.status).toBe(200);
    expect(res.body.data.cartUpdated).toBe(false);
    expect(res.body.data.errorCode).toBe("AMBIGUOUS_ITEM");
    expect(res.body.data.clarificationOptions.length).toBeGreaterThanOrEqual(2);
  });

  it("14. Blocks adding items from an incompatible canteen ('Add 1 alfredo pasta.')", async () => {
    const res = await askAi("Add 1 alfredo pasta.", { selectedCanteenId: null });
    expect(res.status).toBe(200);
    expect(res.body.data.cartUpdated).toBe(false);
    expect(res.body.data.errorCode).toBe("CANTEEN_MISMATCH");
    expect(res.body.data.response).toContain("AI Test Main Canteen");
    expect(res.body.data.response).toContain("AI Test North Cafe");
  });

  it("15. Returns failure cleanly when batch cart API fails (non-existent or over-stock item) with zero DB mutation", async () => {
    const beforeRes = await request(app)
      .get("/api/v2/customer/cart")
      .set("Authorization", `Bearer ${customerToken}`);

    const failRes = await request(app)
      .post("/api/v2/customer/cart/batch")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        operations: [{ action: "ADD", menuItemId: "non-existent-item-id", quantity: 1 }],
      });

    expect(failRes.status).toBe(404);
    expect(failRes.body.success).toBe(false);
    expect(failRes.body.code).toBe("ITEM_NOT_FOUND");

    const afterRes = await request(app)
      .get("/api/v2/customer/cart")
      .set("Authorization", `Bearer ${customerToken}`);
    expect(afterRes.body.data.items).toEqual(beforeRes.body.data.items);
  });

  it("16. Deduplicates repeated requests using identical idempotencyKey", async () => {
    const [beforeTea] = await queryRows<RowDataPacket[]>(
      "SELECT quantity FROM customer_cart_items WHERE user_id = ? AND menu_item_id = ?",
      [customerId, teaId]
    );
    const startQty = Number(beforeTea.quantity);
    const idemKey = `ai-idem-replay-${suffix}`;

    const first = await askAi("Add 1 tea.", { idempotencyKey: idemKey });
    expect(first.status).toBe(200);
    expect(first.body.data.cartUpdated).toBe(true);

    const replay = await askAi("Add 1 tea.", { idempotencyKey: idemKey });
    expect(replay.status).toBe(200);
    expect(replay.body.data.cartUpdated).toBe(false);

    const [afterTea] = await queryRows<RowDataPacket[]>(
      "SELECT quantity FROM customer_cart_items WHERE user_id = ? AND menu_item_id = ?",
      [customerId, teaId]
    );
    expect(Number(afterTea.quantity)).toBe(startQty + 1);
  });

  it("17. Supports Hinglish phrases ('sabse sasta veg item' & '2 samosa aur 1 chai') and clears DB cart on checkout", async () => {
    const hinglishCheap = await askAi("sabse sasta veg item dikhao");
    expect(hinglishCheap.status).toBe(200);
    expect(hinglishCheap.body.data.intent).toBe("CHEAPEST_ITEM");
    expect(hinglishCheap.body.data.items[0].id).toBe(teaId);

    // Clear cart first, then add via Hinglish multi-item phrase
    await askAi("clear cart");
    const hinglishAdd = await askAi("2 samosa aur 1 chai daal do");
    expect(hinglishAdd.status).toBe(200);
    expect(hinglishAdd.body.data.intent).toBe("ADD_MULTIPLE_ITEMS");
    expect(hinglishAdd.body.data.cartUpdated).toBe(true);
    expect(hinglishAdd.body.data.cart.items).toHaveLength(2);

    // Checkout should clear MySQL customer_cart_items atomically
    const orderRes = await request(app)
      .post("/api/v2/customer/orders")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        canteenId: canteen1Id,
        items: hinglishAdd.body.data.cart.items.map((i: any) => ({
          menuItemId: i.id,
          quantity: i.quantity,
        })),
        paymentMethod: "WALLET",
      });
    expect(orderRes.status).toBe(201);

    const remainingCartRows = await queryRows<RowDataPacket[]>(
      "SELECT id FROM customer_cart_items WHERE user_id = ?",
      [customerId]
    );
    expect(remainingCartRows).toHaveLength(0);
  });
});
