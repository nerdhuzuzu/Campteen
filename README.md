# Campteen — Centralized Campus Food Ordering & Canteen Management Platform

Production-ready campus dining platform featuring role-based portals (**Customer**, **Canteen Manager**, **Administrator**), public outlet & menu browsing, Gmail SMTP Email OTP authentication, Razorpay Payment Gateway (`UPI`, Cards, NetBanking, Wallets), digital wallet double-entry ledger, real-time Kitchen Display System (`Socket.IO`), smart inventory, and MySQL analytics (`campusbite_v2`).

## Project Structure

- `frontend/` — React + Vite + TypeScript + Tailwind CSS v4 + TanStack Query + Zustand + Recharts
- `backend/` — Node.js + Express + TypeScript + MySQL (`mysql2`) + Socket.IO + Nodemailer + Razorpay SDK
- `database/` — Versioned MySQL schema migrations & one-time admin bootstrap script
- `documentation/` — Production configuration & Razorpay setup guide ([RAZORPAY_PAYMENT_GUIDE.md](documentation/RAZORPAY_PAYMENT_GUIDE.md))

## Quick Local Setup

### 1. Backend (`PORT=5002`)

```bash
cd backend
cp .env.example .env   # Fill MySQL, JWT, Gmail SMTP, and Razorpay Test keys
npm install
npm run migrate
npm run bootstrap:admin
npm run dev
```

### 2. Frontend (`PORT=5174`)

```bash
cd frontend
cp .env.example .env   # Set VITE_RAZORPAY_KEY_ID and VITE_PUBLIC_APP_URL
npm install
npm run dev
```

## Testing & Verification

```bash
cd backend
npm run build
npm test
```

```bash
cd frontend
npm run build
```

For Razorpay Test Mode, raw-body Webhook setup, and Live Mode transition instructions, see [documentation/RAZORPAY_PAYMENT_GUIDE.md](documentation/RAZORPAY_PAYMENT_GUIDE.md).
