-- =============================================================================
-- Campteen (campusbite_v2) — Migration 006: Customer Care Support Tickets
-- Stores genuine student and guest support inquiries submitted via /customer-care.
-- =============================================================================

CREATE TABLE IF NOT EXISTS support_tickets (
  id CHAR(36) PRIMARY KEY,
  ticket_number VARCHAR(32) NOT NULL UNIQUE,
  user_id CHAR(36) NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(191) NOT NULL,
  category ENUM(
    'ORDER_ISSUE',
    'PAYMENT_WALLET',
    'CANCELLED_REJECTED',
    'ACCOUNT_OTP',
    'GENERAL_FEEDBACK'
  ) NOT NULL DEFAULT 'GENERAL_FEEDBACK',
  order_number VARCHAR(64) NULL,
  message TEXT NOT NULL,
  status ENUM('OPEN', 'IN_PROGRESS', 'RESOLVED') NOT NULL DEFAULT 'OPEN',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_support_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_support_user (user_id, created_at),
  INDEX idx_support_email (email, created_at),
  INDEX idx_support_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
