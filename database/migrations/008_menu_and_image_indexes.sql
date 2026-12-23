-- =============================================================================
-- Campteen — Migration 008: Catalog, Category, Image & Manager Lookup Indexes
-- Executed idempotently by ensureV2Schema() on startup / migration runs.
-- =============================================================================

CREATE INDEX idx_v2_canteens_pub_list ON canteens (status, is_deleted, name);
CREATE INDEX idx_v2_mcat_canteen_active ON menu_categories (canteen_id, is_active, sort_order, name);
CREATE INDEX idx_v2_mitem_canteen_pub ON menu_items (canteen_id, is_deleted, is_available, name);
CREATE INDEX idx_v2_menu_images_canteen ON menu_images (canteen_id, file_name);
CREATE INDEX idx_v2_canteen_mgr_user ON canteen_managers (user_id, canteen_id);
