# Campteen — Centralized Campus Food Ordering & Canteen Management Platform

**Repository:** `nerdhuzuzu/Campteen`

Campteen is a full-stack campus dining platform featuring role-based portals (**Customer**, **Canteen Manager**, **Administrator**), public outlet & menu browsing, Gmail SMTP Email OTP and Google OAuth 2.0 authentication, counter pickup tokens (`WALLET` and `CASH` counter payments), a double-entry student wallet ledger, real-time Kitchen Display System (`Socket.IO`), live queue archival & Order History, smart ingredient inventory, Web Push notifications, verified order reviews, Customer Care ticketing, and MySQL analytics.

## Project Structure

- `frontend/` — React + Vite + TypeScript + Tailwind CSS v4 + TanStack Query + Zustand + Recharts (deployed to Vercel service **`campteen`**)
- `backend/` — Node.js + Express + TypeScript + MySQL (`mysql2`) + Socket.IO + Nodemailer (deployed to Render service **`campteen-api`**)
- `database/` — Versioned MySQL migrations (`001`–`007`) & administrator bootstrap script (`bootstrap_admin.ts`)
- `documentation/` — Production setup & deployment guide ([DEPLOYMENT.md](documentation/DEPLOYMENT.md))

## Database Configuration

Campteen uses the dedicated MySQL schema **`campteen`** in production (configurable via `CAMPTEEN_DB_NAME` or `CAMPTEEN_DATABASE_URL` in `backend/.env`). The backend automatically runs idempotent schema and index migrations (`ensureV2Schema`) on startup and isolates connections from any legacy `campus_canteen` schema.

## Quick Local Setup

### 1. Backend (`PORT=5002`)

```bash
cd backend
cp .env.example .env   # Configure MySQL, CAMPTEEN_JWT_SECRET, and Gmail SMTP / Google OAuth credentials
npm install
npm run migrate
npm run bootstrap:admin
npm run dev
```

### 2. Frontend (`PORT=5174`)

```bash
cd frontend
cp .env.example .env   # Set VITE_PUBLIC_APP_URL, VITE_CAMPTEEN_API_URL, and VITE_CAMPTEEN_WS_URL
npm install
npm run dev
```

### 3. Docker Compose (MySQL + Backend + Frontend)

```bash
docker compose up --build
```

- Frontend: `http://localhost:5174`
- Backend Health: `http://localhost:5002/api/v2/health`

## Production Deployment

See the full production deployment runbook in [documentation/DEPLOYMENT.md](documentation/DEPLOYMENT.md) covering:
1. Cloud MySQL / TiDB Cloud setup (`campteen`)
2. Render backend deployment (`campteen-api`)
3. Production database & admin provisioning
4. Vercel frontend deployment (`campteen`)
5. CORS & Google OAuth configuration
6. End-to-end production verification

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
