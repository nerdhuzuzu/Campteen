/**
 * Campteen — Production Cloud Database Provisioning & Migration Utility
 *
 * Safely provisions the dedicated `campteen` (or configured CAMPTEEN_DB_NAME) database
 * on a MySQL / TiDB Cloud cluster over TLSv1.2, applies all schema & index migrations,
 * and bootstraps the platform administrator.
 */
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import mysql, { type RowDataPacket } from "mysql2/promise";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, "..", "..", ".env") });

async function main() {
  const dbUrlStr = (
    process.env.CAMPTEEN_DATABASE_URL ||
    process.env.V2_DATABASE_URL ||
    ""
  ).trim();

  let host: string;
  let port: number;
  let user: string;
  let password: string;
  let targetDb: string;

  if (dbUrlStr) {
    const parsedUrl = new URL(dbUrlStr);
    host = parsedUrl.hostname;
    port = Number(parsedUrl.port || 4000);
    user = decodeURIComponent(parsedUrl.username);
    password = decodeURIComponent(parsedUrl.password);
    targetDb =
      parsedUrl.pathname.replace(/^\//, "") ||
      (
        process.env.CAMPTEEN_DB_NAME ||
        process.env.V2_DB_NAME ||
        "campteen"
      ).trim();
  } else {
    host = (
      process.env.CAMPTEEN_DB_HOST ||
      process.env.V2_DB_HOST ||
      ""
    ).trim();
    port = Number(
      process.env.CAMPTEEN_DB_PORT || process.env.V2_DB_PORT || 4000
    );
    user = (
      process.env.CAMPTEEN_DB_USER ||
      process.env.V2_DB_USER ||
      ""
    ).trim();
    password =
      process.env.CAMPTEEN_DB_PASSWORD ?? process.env.V2_DB_PASSWORD ?? "";
    targetDb = (
      process.env.CAMPTEEN_DB_NAME ||
      process.env.V2_DB_NAME ||
      "campteen"
    ).trim();

    if (!host || !user) {
      console.error(
        "❌ Set CAMPTEEN_DATABASE_URL or CAMPTEEN_DB_HOST + CAMPTEEN_DB_USER before provisioning."
      );
      process.exit(1);
    }
  }

  if (targetDb === "campus_canteen") {
    console.error(
      "❌ CRITICAL ISOLATION BLOCK: Cannot provision legacy 'campus_canteen'. Use 'campteen'."
    );
    process.exit(1);
  }

  console.log(
    `🔒 Connecting to MySQL / TiDB Cloud (${host}:${port}) over TLSv1.2...`
  );

  const adminConn = await mysql.createConnection({
    host,
    port,
    user,
    password,
    ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true },
  });

  await adminConn.query(
    `CREATE DATABASE IF NOT EXISTS \`${targetDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await adminConn.end();

  // Initialize full Campteen schema & composite indexes using db.ts
  const { ensureV2Schema, pool, queryRows, execQuery } = await import(
    "../config/db.js"
  );
  await ensureV2Schema();

  const adminEmail =
    process.env.ADMIN_BOOTSTRAP_EMAIL?.trim() || "admin@campteen.com";
  const adminPassword =
    process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim() || "ChangeMeAdmin@2026!";
  const adminName =
    process.env.ADMIN_BOOTSTRAP_NAME?.trim() || "Campteen Administrator";

  const roleRows = await queryRows<RowDataPacket[]>(
    "SELECT id FROM roles WHERE name = 'ADMIN' LIMIT 1"
  );
  const adminRoleId = roleRows[0]?.id ?? 3;
  const passwordHash = await bcrypt.hash(adminPassword, 12);

  const existingAdmin = await queryRows<RowDataPacket[]>(
    "SELECT id FROM users WHERE email = ? LIMIT 1",
    [adminEmail]
  );

  if (existingAdmin.length === 0) {
    const adminId = crypto.randomUUID();
    await execQuery(
      `INSERT INTO users (id, role_id, full_name, email, password_hash, email_verified, status)
       VALUES (?, ?, ?, ?, ?, 1, 'ACTIVE')`,
      [adminId, adminRoleId, adminName, adminEmail, passwordHash]
    );
    await execQuery(
      `INSERT INTO audit_logs (id, actor_id, actor_role, entity_type, entity_id, action, new_name, metadata)
       VALUES (?, ?, 'ADMIN', 'USER', ?, 'BOOTSTRAP_ADMIN', ?, ?)`,
      [
        crypto.randomUUID(),
        adminId,
        adminId,
        adminName,
        JSON.stringify({ email: adminEmail }),
      ]
    );
    console.log(
      `✔ Provisioned bootstrap administrator (${adminEmail}) in ${targetDb}`
    );
  } else {
    console.log(
      `✔ Bootstrap administrator (${adminEmail}) already exists in ${targetDb}`
    );
  }

  const tables = await queryRows<RowDataPacket[]>("SHOW TABLES");
  console.log(
    `✅ Production database '${targetDb}' verified with ${tables.length} tables.`
  );
  await pool.end();
}

main().catch((err) => {
  console.error("❌ Cloud database provisioning failed:", err.message);
  process.exit(1);
});
