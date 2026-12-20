# Campteen — Centralized Campus Food Ordering & Canteen Management Platform

Production-ready campus dining platform featuring role-based portals (**Customer**, **Canteen Manager**, **Administrator**), public outlet & menu browsing, Gmail SMTP Email OTP authentication, counter pickup token workflow (`WALLET` and `CASH` counter payment), digital wallet double-entry ledger, real-time Kitchen Display System (`Socket.IO`), smart ingredient inventory, Web Push notifications, verified order reviews, and MySQL analytics.

## Project Structure

- `frontend/` — React + Vite + TypeScript + Tailwind CSS v4 + TanStack Query + Zustand + Recharts
- `backend/` — Node.js + Express + TypeScript + MySQL (`mysql2`) + Socket.IO + Nodemailer
- `database/` — Versioned MySQL schema/index migrations (`001`–`003`) & one-time admin bootstrap script

## Database Naming & Compatibility Note

By default, Campteen connects to the MySQL schema **`campusbite_v2`** (configurable via `V2_DB_NAME` or `V2_DATABASE_URL` in `backend/.env`). Keeping `campusbite_v2` as the configurable default preserves full compatibility with existing local and deployed databases while strictly blocking accidental connection to legacy `campus_canteen`.

## Quick Local Setup

### 1. Backend (`PORT=5002`)

```bash
cd backend
cp .env.example .env   # Fill MySQL, JWT (>= 16 chars in prod), and Gmail SMTP credentials
npm install
npm run migrate
npm run bootstrap:admin
npm run dev
```

### 2. Frontend (`PORT=5174`)

```bash
cd frontend
cp .env.example .env   # Set VITE_PUBLIC_APP_URL and API endpoints
npm install
npm run dev
```

### 3. Docker Compose (MySQL + Backend + Frontend)

```bash
docker compose up --build
```

- Frontend: `http://localhost:5174`
- Backend Health: `http://localhost:5002/api/v2/health`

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
