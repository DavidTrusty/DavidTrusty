-- Dneth Management: Airbnb / short-term rental tables.
-- ADDITIVE ONLY. Creates new tables; never drops, truncates or rewrites existing data.
-- Take a full MySQL backup (phpMyAdmin > Export) before running on the live database.
-- Existing table names `rooms` and `tenants` are ASSUMPTIONS until checked against the
-- production schema. Adjust the REFERENCES lines if the real names differ.

CREATE TABLE IF NOT EXISTS airbnb_rooms (
  room_id          INT UNSIGNED NOT NULL PRIMARY KEY,         -- existing rooms.id
  is_airbnb        TINYINT(1)   NOT NULL DEFAULT 1,
  is_enabled       TINYINT(1)   NOT NULL DEFAULT 1,            -- open for bookings
  listing_url      VARCHAR(500) NULL,
  ical_import_url  VARCHAR(1000) NULL,                         -- Airbnb "Export calendar" link
  export_token     CHAR(40)     NOT NULL,                      -- secret for our export link
  last_sync_ok_at  DATETIME     NULL,
  last_sync_error  VARCHAR(500) NULL,
  updated_at       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_export_token (export_token)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS airbnb_reservations (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  room_id         INT UNSIGNED NOT NULL,
  tenant_id       INT UNSIGNED NULL,          -- existing tenants.id, set once the guest is identified
  guest_name      VARCHAR(190) NULL,          -- NULL for imported bookings without details
  check_in        DATE NOT NULL,
  check_out       DATE NOT NULL,              -- departure day; the room is free that night
  total_amount    DECIMAL(10,2) NULL,         -- whole-stay price entered by the owner
  status          ENUM('confirmed','unidentified','blocked','cancelled') NOT NULL DEFAULT 'confirmed',
  source          ENUM('manual','ical') NOT NULL DEFAULT 'manual',
  ical_uid        VARCHAR(255) NULL,          -- UID from the Airbnb iCal feed
  ical_missing_since DATETIME NULL,           -- event vanished from feed; flagged, not deleted
  cleaned_at      DATETIME NULL,
  client_request_id CHAR(36) NULL,            -- idempotency key from the form (stops double submits)
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_room_uid (room_id, ical_uid),
  UNIQUE KEY uq_client_request (client_request_id),
  KEY ix_room_dates (room_id, check_in, check_out),
  KEY ix_tenant (tenant_id),
  CHECK (check_out > check_in)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Money actually received / paid out, separate from the booking value.
CREATE TABLE IF NOT EXISTS airbnb_ledger (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  reservation_id  INT UNSIGNED NULL,          -- NULL for room-level expenses
  room_id         INT UNSIGNED NOT NULL,
  kind            ENUM('payment','fee','expense','refund') NOT NULL,
  amount          DECIMAL(10,2) NOT NULL,
  entry_date      DATE NOT NULL,
  note            VARCHAR(255) NULL,
  client_request_id CHAR(36) NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ledger_request (client_request_id),
  KEY ix_res (reservation_id),
  KEY ix_room_date (room_id, entry_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS airbnb_sync_log (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  room_id    INT UNSIGNED NOT NULL,
  started_at DATETIME NOT NULL,
  ok         TINYINT(1) NOT NULL,
  added      INT NOT NULL DEFAULT 0,
  changed    INT NOT NULL DEFAULT 0,
  flagged    INT NOT NULL DEFAULT 0,
  message    VARCHAR(500) NULL,
  KEY ix_room (room_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The one change to an existing table: tag tenants as long-term or Airbnb.
-- Run through php/migrate.php, which checks information_schema first so it is safe to re-run.
-- ALTER TABLE tenants ADD COLUMN tenant_type ENUM('long_term','airbnb') NOT NULL DEFAULT 'long_term';
