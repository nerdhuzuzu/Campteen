-- =============================================================================
-- Campteen (campusbite_v2) — Migration 003: Composite Performance Indexes
-- Executed idempotently by ensureV2Schema() on startup / migration runs.
-- =============================================================================

CREATE INDEX idx_v2_orders_customer_status ON orders (customer_id, status, created_at);
CREATE INDEX idx_v2_orders_canteen_pay ON orders (canteen_id, payment_status, payment_method, created_at);
CREATE INDEX idx_v2_orders_payment_status ON orders (payment_status, created_at);
CREATE INDEX idx_v2_menu_canteen_avail_sort ON menu_items (canteen_id, is_deleted, is_available, total_orders);
CREATE INDEX idx_v2_wallet_user_ref ON wallet_ledger (user_id, reference_id);
CREATE INDEX idx_v2_otp_lookup ON otp_verifications (target, channel, purpose, created_at);
CREATE INDEX idx_v2_reviews_canteen_type ON reviews (canteen_id, target_type, status, created_at);
CREATE INDEX idx_v2_inv_canteen_del ON inventory (canteen_id, is_deleted, quantity, min_threshold);
CREATE INDEX idx_v2_im_canteen_type ON inventory_movements (canteen_id, movement_type, created_at);
