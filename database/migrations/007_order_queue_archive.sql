-- =============================================================================
-- Campteen (campusbite_v2) — Migration 007: Live Order Queue Soft Archive
-- Allows canteen managers to manually remove COMPLETED orders from the Live
-- Order Queue without deleting orders, items, payments, or historical analytics.
-- =============================================================================

ALTER TABLE orders
  ADD COLUMN queue_archived TINYINT(1) NOT NULL DEFAULT 0 AFTER cancelled_at,
  ADD COLUMN queue_archived_at DATETIME NULL AFTER queue_archived;

CREATE INDEX idx_orders_canteen_queue ON orders (canteen_id, queue_archived, created_at);
