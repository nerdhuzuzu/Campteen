# Campteen — Razorpay Payment Gateway Setup & Security Guide

## 1. Architecture Overview

Campteen integrates the official Razorpay Node.js SDK (`razorpay`) on the Express backend and Razorpay Standard Checkout (`https://checkout.razorpay.com/v1/checkout.js`) on the React frontend.

- **Server-Side Pricing Only:** Cart totals, 5% GST, and final payable amounts (`amountPaise`) are computed exclusively from locked MySQL `menu_items` records inside a database transaction (`FOR UPDATE`). Any frontend-manipulated price or total is ignored.
- **Official Order Creation:** When a customer selects Online Payment (`RAZORPAY`), the backend creates the Razorpay order via `razorpay.orders.create(...)` and stores `gateway_order_id` alongside the internal `orders` and `payments` records.
- **HMAC-SHA256 Checkout Signature Verification:** `POST /api/v2/customer/payments/verify` verifies `razorpay_order_id|razorpay_payment_id` against `RAZORPAY_KEY_SECRET` using constant-time `crypto.timingSafeEqual`, and fetches the authoritative payment from Razorpay (`razorpay.payments.fetch`) to confirm `order_id`, `amount === expectedPaise`, `currency === "INR"`, and `status === "captured"` before marking the order `PAID` and the payment `SUCCESS`.
- **Idempotent Raw-Body Webhooks:** `POST /api/v2/webhooks/razorpay` verifies `x-razorpay-signature` against raw request bytes (`req.rawBody`) and deduplicates `x-razorpay-event-id` via `payment_webhook_events` so duplicate webhook events or closed-tab payments never double-process or miss capture.
- **Retry & Recovery Without Duplicate Orders:** Failed or dismissed payments keep the same internal order ID. Retrying calls `POST /api/v2/customer/payments/create-order` for that order; network drops or page refreshes can reconcile directly via `POST /api/v2/customer/payments/sync/:orderId`.
- **Manager Restriction:** Managers can view payment status, method/channel, and transaction references, and filter by payment status (`PAID`, `PENDING`, `FAILED`, `REFUNDED`). Managers **cannot** manually mark an unpaid online Razorpay order as accepted, completed, or paid.

---

## 2. Environment Variables

### Backend (`backend/.env`)

```env
RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxxxx
RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxxxxxx
RAZORPAY_WEBHOOK_SECRET=your_razorpay_webhook_secret
```

### Frontend (`frontend/.env` / Vercel)

```env
VITE_RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxxxx
```

> **Security Rule:** Never expose `RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET` in any `VITE_*` variable or commit `.env` files to GitHub.

---

## 3. Enabling Razorpay Test Mode

1. Sign in to the [Razorpay Dashboard](https://dashboard.razorpay.com/) and toggle the top bar to **Test Mode**.
2. Go to **Account & Settings -> API Keys** and generate **Test API Keys**.
3. Set `RAZORPAY_KEY_ID` (`rzp_test_...`) and `RAZORPAY_KEY_SECRET` in your backend `.env` (or Render/host environment variables).
4. Set `VITE_RAZORPAY_KEY_ID` (`rzp_test_...`) in `frontend/.env` (or Vercel Environment Variables).
5. Restart both servers. You can verify the active mode at `GET /api/v2/public/payment-config` (`mode: "TEST"`).
6. During Test Checkout:
   - **UPI:** Enter `success@razorpay` for simulated success or `failure@razorpay` for simulated failure.
   - **Cards / NetBanking:** Use Razorpay's official Test Cards & NetBanking success/failure options.

---

## 4. Configuring Razorpay Webhooks

1. In Razorpay Dashboard, navigate to **Account & Settings -> Webhooks -> + Add New Webhook**.
2. Set the **Webhook URL** to your deployed backend HTTPS endpoint:
   ```text
   https://<your-backend-domain>/api/v2/webhooks/razorpay
   ```
3. Generate a strong **Secret**, and copy it into `RAZORPAY_WEBHOOK_SECRET` on your backend hosting platform.
4. Subscribe to these events:
   - `payment.captured`
   - `order.paid`
   - `payment.failed`
   - `refund.processed`
   - `refund.created`
5. Note: Local `localhost` URLs cannot receive Razorpay cloud webhooks directly unless exposed via a tunnel (such as `ngrok`) during local webhook testing; client verification + `/api/v2/customer/payments/sync/:orderId` handle local recovery immediately.

---

## 5. Switching to Live Mode

1. Complete Razorpay KYC and activate Live Mode in your Razorpay Dashboard.
2. Switch Razorpay Dashboard to **Live Mode** and generate **Live API Keys** (`rzp_live_...`).
3. Update `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and your Live Webhook `RAZORPAY_WEBHOOK_SECRET` on your backend host.
4. Update `VITE_RAZORPAY_KEY_ID` on Vercel (or frontend host) and redeploy.
5. Verify `GET /api/v2/public/payment-config` returns `"mode": "LIVE"`.
