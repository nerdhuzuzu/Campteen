import mysql, {
  type Pool,
  type PoolConnection,
  type RowDataPacket,
  type ResultSetHeader,
  type PoolOptions,
} from "mysql2/promise";
import dotenv from "dotenv";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, "..", "..", ".env") });

function buildPoolOptions(): PoolOptions {
  const dbUrl = (
    process.env.CAMPTEEN_DATABASE_URL ||
    process.env.V2_DATABASE_URL ||
    ""
  ).trim();
  const dbHostEnv = (
    process.env.CAMPTEEN_DB_HOST ||
    process.env.V2_DB_HOST ||
    ""
  ).trim();
  const dbSslEnv = (
    process.env.CAMPTEEN_DB_SSL ||
    process.env.V2_DB_SSL ||
    ""
  ).trim();
  const forceSsl =
    dbSslEnv === "true" ||
    dbSslEnv === "1" ||
    dbUrl.includes("ssl=") ||
    dbUrl.includes("tidbcloud.com") ||
    dbHostEnv.includes("tidbcloud.com");

  const rejectUnauth =
    (process.env.CAMPTEEN_DB_SSL_REJECT_UNAUTHORIZED ??
      process.env.V2_DB_SSL_REJECT_UNAUTHORIZED) !== "false";

  const sslConfig = forceSsl
    ? {
        minVersion: "TLSv1.2" as const,
        rejectUnauthorized: rejectUnauth,
      }
    : undefined;

  const poolLimit = Number(
    process.env.CAMPTEEN_DB_POOL_LIMIT ||
      process.env.V2_DB_POOL_LIMIT ||
      12
  );

  if (dbUrl) {
    const parsed = new URL(dbUrl);
    const dbNameFromUrl =
      parsed.pathname.replace(/^\//, "") || "campteen";
    // Isolation guard: prevent accidental connection to legacy database
    if (dbNameFromUrl === "campus_canteen") {
      throw new Error(
        "CRITICAL ISOLATION BLOCK: Database URL points to legacy 'campus_canteen'. Campteen must use its dedicated 'campteen' database."
      );
    }
    return {
      host: parsed.hostname,
      port: Number(parsed.port || 3306),
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: dbNameFromUrl,
      ssl: sslConfig,
      waitForConnections: true,
      connectionLimit: poolLimit,
      queueLimit: 0,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10000,
      multipleStatements: true,
      decimalNumbers: true,
    };
  }

  const dbName = (
    process.env.CAMPTEEN_DB_NAME ||
    process.env.V2_DB_NAME ||
    "campteen"
  ).trim();
  if (dbName === "campus_canteen") {
    throw new Error(
      "CRITICAL ISOLATION BLOCK: Database name is set to legacy 'campus_canteen'. Campteen must use its dedicated 'campteen' database."
    );
  }

  return {
    host: dbHostEnv || "localhost",
    port: Number(
      process.env.CAMPTEEN_DB_PORT || process.env.V2_DB_PORT || 3306
    ),
    user: (
      process.env.CAMPTEEN_DB_USER ||
      process.env.V2_DB_USER ||
      "root"
    ).trim(),
    password:
      process.env.CAMPTEEN_DB_PASSWORD ?? process.env.V2_DB_PASSWORD ?? "",
    database: dbName,
    ssl: sslConfig,
    waitForConnections: true,
    connectionLimit: poolLimit,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    multipleStatements: true,
    decimalNumbers: true,
  };
}

export const dbConfig = buildPoolOptions();
export const pool: Pool = mysql.createPool(dbConfig);

export async function queryRows<T extends RowDataPacket[]>(
  sql: string,
  params: unknown[] = []
): Promise<T> {
  const [rows] = await pool.query<T>(sql, params);
  return rows;
}

export async function execQuery(
  sql: string,
  params: unknown[] = []
): Promise<ResultSetHeader> {
  const [res] = await pool.query<ResultSetHeader>(sql, params);
  return res;
}

export async function withTransaction<T>(
  fn: (conn: PoolConnection) => Promise<T>
): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function ensureV2Schema(): Promise<void> {
  const migrationFiles = [
    "001_initial_schema.sql",
    "002_six_features_upgrade.sql",
    "004_ai_assistant_and_cart.sql",
    "006_support_tickets.sql",
  ];
  for (const file of migrationFiles) {
    const migrationPath = path.resolve(
      __dirname,
      "..",
      "..",
      "..",
      "database",
      "migrations",
      file
    );
    if (fs.existsSync(migrationPath)) {
      const sql = fs.readFileSync(migrationPath, "utf8");
      await pool.query(sql);
    }
  }

  // Ensure enhanced OTP verification, persistent image BLOB, token, inventory, push, and review columns exist
  const schemaAlterMigrations = [
    "ALTER TABLE otp_verifications ADD COLUMN user_id CHAR(36) NULL AFTER id",
    "ALTER TABLE otp_verifications ADD COLUMN email VARCHAR(191) NULL AFTER target",
    "ALTER TABLE otp_verifications ADD COLUMN phone VARCHAR(30) NULL AFTER email",
    "ALTER TABLE otp_verifications ADD COLUMN verified_at DATETIME NULL AFTER verified",
    "ALTER TABLE otp_verifications ADD COLUMN invalidated TINYINT(1) NOT NULL DEFAULT 0 AFTER verified_at",
    "ALTER TABLE otp_verifications ADD COLUMN provider_name VARCHAR(60) NULL AFTER invalidated",
    "ALTER TABLE otp_verifications ADD COLUMN provider_ref_id VARCHAR(191) NULL AFTER provider_name",
    "ALTER TABLE otp_verifications ADD COLUMN failure_category VARCHAR(120) NULL AFTER delivery_status",
    "ALTER TABLE menu_images ADD COLUMN image_data LONGBLOB NULL AFTER size_bytes",
    "ALTER TABLE menu_images ADD COLUMN storage_provider VARCHAR(40) NOT NULL DEFAULT 'MYSQL_BLOB' AFTER image_data",
    "ALTER TABLE payments MODIFY COLUMN status ENUM('PENDING', 'SUCCESS', 'FAILED', 'REFUNDED', 'CAPTURED') NOT NULL DEFAULT 'PENDING'",
    "ALTER TABLE payments ADD COLUMN payment_channel VARCHAR(40) NULL AFTER gateway_signature",
    "ALTER TABLE payments ADD COLUMN failure_reason VARCHAR(300) NULL AFTER payment_channel",
    "ALTER TABLE payments ADD COLUMN paid_at DATETIME NULL AFTER failure_reason",
    "ALTER TABLE payments ADD COLUMN refund_id VARCHAR(128) NULL AFTER paid_at",
    "CREATE INDEX idx_pay_gateway_order ON payments (gateway_order_id)",
    "CREATE INDEX idx_pay_gateway_payment ON payments (gateway_payment_id)",
    "CREATE INDEX idx_pay_status ON payments (status, created_at)",
    // Feature 1 & 2: Live Token & KDS timestamps
    "ALTER TABLE orders ADD COLUMN token_number INT NULL AFTER order_number",
    "ALTER TABLE orders ADD COLUMN token_date DATE NULL AFTER token_number",
    "ALTER TABLE orders ADD COLUMN accepted_at DATETIME NULL AFTER updated_at",
    "ALTER TABLE orders ADD COLUMN preparing_at DATETIME NULL AFTER accepted_at",
    "ALTER TABLE orders ADD COLUMN ready_at DATETIME NULL AFTER preparing_at",
    "ALTER TABLE orders ADD COLUMN completed_at DATETIME NULL AFTER ready_at",
    "ALTER TABLE orders ADD COLUMN cancelled_at DATETIME NULL AFTER completed_at",
    "ALTER TABLE orders ADD COLUMN queue_archived TINYINT(1) NOT NULL DEFAULT 0 AFTER cancelled_at",
    "ALTER TABLE orders ADD COLUMN queue_archived_at DATETIME NULL AFTER queue_archived",
    "CREATE INDEX idx_orders_canteen_queue ON orders (canteen_id, queue_archived, created_at)",
    "ALTER TABLE orders ADD UNIQUE KEY uq_canteen_date_token (canteen_id, token_date, token_number)",
    // Feature 3: Smart Inventory soft delete, expiry/restock movements, cost & order refs
    "ALTER TABLE inventory ADD COLUMN is_deleted TINYINT(1) NOT NULL DEFAULT 0 AFTER unit_cost",
    "ALTER TABLE inventory_movements MODIFY COLUMN movement_type ENUM('PURCHASE', 'CONSUMPTION', 'WASTAGE', 'EXPIRY', 'ADJUSTMENT', 'RESTOCK') NOT NULL",
    "ALTER TABLE inventory_movements ADD COLUMN unit_cost_snapshot DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER quantity",
    "ALTER TABLE inventory_movements ADD COLUMN reference_order_id CHAR(36) NULL AFTER reason",
    // Feature 4: Push preference
    "ALTER TABLE customer_preferences ADD COLUMN push_notifications_enabled TINYINT(1) NOT NULL DEFAULT 1 AFTER budget_enabled",
    // Feature 5: Reviews enhancements (canteen ratings, manager replies, moderation)
    "ALTER TABLE reviews ADD COLUMN target_type ENUM('MENU_ITEM', 'CANTEEN') NOT NULL DEFAULT 'MENU_ITEM' AFTER id",
    "ALTER TABLE reviews MODIFY COLUMN menu_item_id CHAR(36) NULL",
    "ALTER TABLE reviews ADD COLUMN order_item_id CHAR(36) NULL AFTER order_id",
    "ALTER TABLE reviews ADD COLUMN manager_reply VARCHAR(600) NULL AFTER comment",
    "ALTER TABLE reviews ADD COLUMN replied_at DATETIME NULL AFTER manager_reply",
    "ALTER TABLE reviews ADD COLUMN replied_by CHAR(36) NULL AFTER replied_at",
    "ALTER TABLE reviews ADD COLUMN status ENUM('VISIBLE', 'HIDDEN', 'REMOVED') NOT NULL DEFAULT 'VISIBLE' AFTER replied_by",
    "ALTER TABLE reviews ADD COLUMN moderation_note VARCHAR(300) NULL AFTER status",
    "ALTER TABLE reviews ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at",
    "CREATE INDEX idx_reviews_canteen_status ON reviews (canteen_id, status, created_at)",
    "CREATE INDEX idx_reviews_order ON reviews (order_id)",
    // Google OAuth 2.0 & Avatar support
    "ALTER TABLE users ADD COLUMN auth_provider ENUM('EMAIL', 'GOOGLE', 'HYBRID') NOT NULL DEFAULT 'EMAIL' AFTER password_hash",
    "ALTER TABLE users ADD COLUMN google_sub VARCHAR(128) NULL AFTER auth_provider",
    "ALTER TABLE users ADD COLUMN avatar_url VARCHAR(500) NULL AFTER google_sub",
    "CREATE UNIQUE INDEX uq_users_google_sub ON users (google_sub)",
  ];
  for (const stmt of schemaAlterMigrations) {
    try {
      await pool.query(stmt);
    } catch {
      // Ignore ER_DUP_FIELDNAME (1060) if column/index already exists
    }
  }

  // Apply idempotent composite index statements from 003 & 008 performance index migrations
  for (const idxFile of [
    "003_performance_indexes.sql",
    "008_menu_and_image_indexes.sql",
  ]) {
    const perfMigrationPath = path.resolve(
      __dirname,
      "..",
      "..",
      "..",
      "database",
      "migrations",
      idxFile
    );
    if (fs.existsSync(perfMigrationPath)) {
      const perfSql = fs.readFileSync(perfMigrationPath, "utf8");
      const statements = perfSql
        .split(";")
        .map((s) =>
          s
            .split("\n")
            .filter((line) => !line.trimStart().startsWith("--"))
            .join("\n")
            .trim()
        )
        .filter((s) => s.length > 0);
      for (const stmt of statements) {
        try {
          await pool.query(stmt);
        } catch (err) {
          const errno = (err as { errno?: number })?.errno;
          // 1061 = ER_DUP_KEYNAME (index already exists)
          if (errno !== 1061) {
            throw err;
          }
        }
      }
    }
  }
}
