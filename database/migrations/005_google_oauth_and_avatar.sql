-- =============================================================================
-- Campteen (campusbite_v2) — Migration 005: Google OAuth 2.0 & Avatar Support
-- Applied idempotently by ensureV2Schema() on startup / migration runs.
-- =============================================================================

ALTER TABLE users ADD COLUMN auth_provider ENUM('EMAIL', 'GOOGLE', 'HYBRID') NOT NULL DEFAULT 'EMAIL' AFTER password_hash;
ALTER TABLE users ADD COLUMN google_sub VARCHAR(128) NULL AFTER auth_provider;
ALTER TABLE users ADD COLUMN avatar_url VARCHAR(500) NULL AFTER google_sub;
CREATE UNIQUE INDEX uq_users_google_sub ON users (google_sub);
