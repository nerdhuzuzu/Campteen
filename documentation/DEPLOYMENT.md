# Campteen — Production Deployment Guide

**GitHub Repository:** `nerdhuzuzu/Campteen`
**Backend Service (Render):** `campteen-api`
**Frontend Service (Vercel):** `campteen`
**Production Database:** `campteen`

Deploy Campteen in order: **Cloud MySQL (`campteen`) → Render Backend (`campteen-api`) → Provisioning & Admin Bootstrap → Vercel Frontend (`campteen`) → CORS & Google OAuth → Live Verification**.

---

## 1. Cloud MySQL Database Setup (`campteen`)

Campteen requires a MySQL 8.0-compatible database with TLS (such as TiDB Cloud Starter/Serverless).

1. Create a dedicated cluster in TiDB Cloud (for example, **`campteen-db`**) in a region close to your Render service.
2. In **Connect**, generate a strong database password and save the connection details:
   - `Host` (for example `gateway01.<region>.prod.aws.tidbcloud.com`)
   - `Port` (`4000` for TiDB Cloud, `3306` for standard MySQL)
   - `User` and `Password`
3. Under **Settings → Networking**, allow public access (`0.0.0.0/0` or Render egress IPs) so `campteen-api` can connect.
4. Create the dedicated database schema in **SQL Editor**:
   ```sql
   CREATE DATABASE IF NOT EXISTS campteen
     CHARACTER SET utf8mb4
     COLLATE utf8mb4_unicode_ci;
   ```

---

## 2. Render Backend Deployment (`campteen-api`)

Campteen runs Express + Socket.IO real-time kitchen rooms, so the backend must be hosted on a persistent Node.js runtime on **Render** using `render.yaml`.

1. Open [Render](https://render.com) → **New +** → **Blueprint** (or **Web Service**) and select **`nerdhuzuzu/Campteen`** (`main` branch).
2. Confirm the service configuration:
   - **Service Name:** `campteen-api`
   - **Root Directory:** `backend`
   - **Runtime:** `Node`
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm run start`
   - **Health Check Path:** `/api/v2/health`
3. Configure **Environment Variables** in Render (referencing `backend/.env.example`):
   - **Application & Security:**
     - `NODE_ENV=production`
     - `PORT=5002`
     - `CAMPTEEN_JWT_SECRET=<at least 16 random characters; auto-generated in Blueprint>`
     - `CAMPTEEN_REFRESH_SECRET=<random secret; auto-generated in Blueprint>`
     - `CAMPTEEN_JWT_EXPIRES_IN=12h`
   - **Database:**
     - `CAMPTEEN_DB_HOST=<your TiDB Cloud host>`
     - `CAMPTEEN_DB_PORT=4000`
     - `CAMPTEEN_DB_USER=<your DB username>`
     - `CAMPTEEN_DB_PASSWORD=<your DB password>`
     - `CAMPTEEN_DB_NAME=campteen`
     - `CAMPTEEN_DB_SSL=true`
     - *(Or set a single `CAMPTEEN_DATABASE_URL` URI ending in `/campteen`.)*
   - **Gmail SMTP (Email OTP):**
     - `SMTP_HOST=smtp.gmail.com`
     - `SMTP_PORT=587`
     - `SMTP_USER=campteen.zeal@gmail.com`
     - `SMTP_PASS=<16-character Google App Password>`
     - `SMTP_FROM="Campteen <campteen.zeal@gmail.com>"`
   - **Administrator Bootstrap:**
     - `ADMIN_BOOTSTRAP_NAME=Campteen Administrator`
     - `ADMIN_BOOTSTRAP_EMAIL=<your admin login email>`
     - `ADMIN_BOOTSTRAP_PASSWORD=<strong admin password>`
   - **Google OAuth & Optional Integrations:**
     - `GOOGLE_CLIENT_ID=<your Google OAuth 2.0 Web Client ID>`
     - Optional: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `GEMINI_API_KEY`
   - **Frontend / CORS (update with exact domain in Step 5):**
     - `CAMPTEEN_FRONTEND_URL=https://campteen.vercel.app`
     - `CAMPTEEN_CORS_ORIGINS=https://campteen.vercel.app`
4. Deploy `campteen-api` and confirm `https://<your-render-service>.onrender.com/api/v2/health` returns JSON with `"status": "connected"` and `"database": "campteen"`.

---

## 3. Production Database and Admin Provisioning

When `campteen-api` boots (`npm run start`), `ensureV2Schema()` runs automatically to apply SQL migrations (`001`–`007`) and composite indexes.

To provision the database schema and create the initial **Administrator** user from scratch:

1. In Render **Shell** (or from `backend/` locally with `CAMPTEEN_DATABASE_URL` pointing to your cloud cluster):
   ```bash
   cd backend
   npm run provision:prod
   ```
   *(If tables already exist and you only need to create/update the bootstrap admin account, run `npm run bootstrap:admin`.)*
2. Verify in TiDB Cloud **SQL Editor** (`USE campteen; SHOW TABLES;`) that all tables (`users`, `roles`, `canteens`, `menu_items`, `orders`, `order_items`, `payments`, `wallet_ledger`, `inventory`, `support_tickets`, etc.) exist cleanly.

---

## 4. Vercel Frontend Deployment (`campteen`)

1. Open [Vercel](https://vercel.com) → **Add New Project** → import **`nerdhuzuzu/Campteen`**.
2. On the import screen, click **`Import single project →`** next to **`frontend` (`Vite`)** (do **not** import the root directory as a multi-service project).
3. Confirm settings (loaded automatically from `frontend/vercel.json`):
   - **Project Name:** `campteen`
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Configure **Environment Variables** in Vercel (referencing `frontend/.env.example`):
   - `VITE_CAMPTEEN_API_URL=https://<your-render-service>.onrender.com/api/v2`
   - `VITE_CAMPTEEN_WS_URL=https://<your-render-service>.onrender.com`
   - `VITE_PUBLIC_APP_URL=https://<your-vercel-domain>.vercel.app`
   - `VITE_GOOGLE_CLIENT_ID=<same Google OAuth 2.0 Web Client ID used in backend>`
5. Click **Deploy**.

---

## 5. CORS and Google OAuth Configuration

Once Vercel assigns your live HTTPS domain (for example `https://campteen.vercel.app`):

1. **Render CORS Configuration:**
   - In Render → `campteen-api` → **Environment**, verify:
     - `CAMPTEEN_FRONTEND_URL=https://<your-exact-vercel-domain>.vercel.app`
     - `CAMPTEEN_CORS_ORIGINS=https://<your-exact-vercel-domain>.vercel.app`
   - Do not include a trailing `/` on URLs (`cors.ts` compares normalized origins strictly when `NODE_ENV=production`). Save to redeploy if changed.
2. **Vercel Public URL Sync:**
   - Confirm `VITE_PUBLIC_APP_URL` in Vercel matches `https://<your-exact-vercel-domain>.vercel.app` and redeploy if you added it after the first deploy.
3. **Google Cloud Console OAuth Origins:**
   - Open Google Cloud Console → **Google Auth Platform** → **Clients** → edit your **`Campteen Web`** OAuth 2.0 Client ID.
   - Under **Authorized JavaScript origins**, keep `http://localhost:5174` (for local development) and add `https://<your-exact-vercel-domain>.vercel.app`, then click **Save**.

---

## 6. Final Production Verification

1. **Frontend Routing & Public Pages:**
   - Open `https://<your-exact-vercel-domain>.vercel.app` → confirm active outlets load.
   - Refresh directly on `/customer/dashboard`, `/about-us`, `/customer-care`, and `/privacy-policy` to confirm SPA rewrites in `frontend/vercel.json` work without 404 errors.
2. **Customer Care & Support API:**
   - Submit a test inquiry on `/customer-care` and confirm a `SUP-...` ticket reference is returned and stored in `support_tickets`.
3. **Admin & Manager Setup:**
   - Sign in at `/login/admin` using your bootstrapped administrator credentials.
   - Check **OTP & Platform Config** to verify Gmail SMTP connectivity, create a canteen establishment, and assign a canteen manager.
   - Sign in at `/login/manager`, add menu dishes with uploaded images, and verify **Dashboard Overview**, **Live Order Queue**, **Order History**, **Menu**, **Smart Inventory**, **Sales & Analytics**, and **Ratings & Reviews**.
4. **Customer Ordering & Real-Time Flow:**
   - Register/verify a customer via Gmail OTP or **Continue with Google** on `/login/customer`.
   - Place an order, verify real-time updates in Manager **Live Order Queue** via Socket.IO, progress through `ACCEPTED → PREPARING → READY → COMPLETED`, remove the completed order from the queue, and confirm it remains in **Order History** and analytics.
