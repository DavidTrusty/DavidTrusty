-- KH GoPay schema. One database per environment (demo / sandbox / production); the environment is
-- also stamped into the `meta` table and checked at start-up so databases can never be mixed up.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE meta (key text PRIMARY KEY, value text NOT NULL);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  phone text UNIQUE,
  full_name text NOT NULL,
  nationality text NOT NULL,
  language text NOT NULL DEFAULT 'en',
  home_currency text NOT NULL,
  passcode_hash text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  failed_attempts int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  kyc_status text NOT NULL DEFAULT 'not_started' CHECK (kyc_status IN ('not_started','in_progress','pending_review','approved','rejected')),
  is_demo_account boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_active_at timestamptz,
  CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

CREATE TABLE otp_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel text NOT NULL CHECK (channel IN ('email','phone')),
  identifier text NOT NULL,
  code_hash text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  registration_token_hash text,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON otp_challenges (identifier, created_at);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  device_id text NOT NULL,
  device_name text,
  platform text,
  access_hash text NOT NULL UNIQUE,
  access_expires_at timestamptz NOT NULL,
  refresh_hash text NOT NULL UNIQUE,
  previous_refresh_hash text,
  refresh_expires_at timestamptz NOT NULL,
  biometric_public_key text,
  ip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_reason text
);
CREATE INDEX ON sessions (user_id);
CREATE INDEX ON sessions (previous_refresh_hash);

CREATE TABLE step_up (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  session_id uuid NOT NULL REFERENCES sessions(id),
  nonce text NOT NULL,
  method text,
  token_hash text UNIQUE,
  challenge_expires_at timestamptz NOT NULL,
  token_expires_at timestamptz,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE kyc_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','pending_review','approved','rejected')),
  passport_captured boolean NOT NULL DEFAULT false,
  selfie_captured boolean NOT NULL DEFAULT false,
  simulated boolean NOT NULL DEFAULT true,
  review_note text,
  reviewed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  reviewed_at timestamptz
);
CREATE INDEX ON kyc_submissions (user_id);

-- Cards: only a provider token and non-sensitive display data. PAN / CVV / PIN are never accepted.
CREATE TABLE cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  provider text NOT NULL,
  provider_token text NOT NULL,
  network text NOT NULL CHECK (network IN ('visa','mastercard')),
  funding text NOT NULL CHECK (funding IN ('debit','credit')),
  last4 text NOT NULL CHECK (last4 ~ '^[0-9]{4}$'),
  exp_month int NOT NULL CHECK (exp_month BETWEEN 1 AND 12),
  exp_year int NOT NULL,
  issuer_country text,
  nickname text,
  verification_status text NOT NULL DEFAULT 'verified' CHECK (verification_status IN ('verified','pending','failed')),
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz
);
CREATE UNIQUE INDEX cards_one_default ON cards (user_id) WHERE is_default AND removed_at IS NULL;
CREATE INDEX ON cards (user_id);

CREATE TABLE fx_rates (
  id bigserial PRIMARY KEY,
  currency text NOT NULL,              -- units of `currency` per 1 USD
  rate numeric(24,10) NOT NULL CHECK (rate > 0),
  source text NOT NULL,
  as_of timestamptz NOT NULL DEFAULT now(),
  created_by text
);
CREATE INDEX ON fx_rates (currency, as_of DESC);

CREATE TABLE settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  card_id uuid NOT NULL REFERENCES cards(id),
  qr_payload text NOT NULL,
  qr_sha256 text NOT NULL,
  decoded jsonb NOT NULL,
  recipient_name text NOT NULL,
  recipient_city text,
  recipient_account text NOT NULL,
  recipient_institution text,
  recipient_verification text NOT NULL,
  category text NOT NULL,
  txn_currency text NOT NULL CHECK (txn_currency IN ('USD','KHR')),
  txn_amount_minor bigint NOT NULL CHECK (txn_amount_minor > 0),
  usd_equivalent_minor bigint NOT NULL,
  home_currency text NOT NULL,
  mid_rate text NOT NULL,
  customer_rate text NOT NULL,
  fx_markup_bps int NOT NULL,
  fx_markup_minor bigint NOT NULL,
  converted_minor bigint NOT NULL,
  fee_bps int NOT NULL,
  fee_fixed_minor bigint NOT NULL,
  fee_minor bigint NOT NULL,
  total_minor bigint NOT NULL,
  rate_as_of timestamptz NOT NULL,
  rate_source text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  environment text NOT NULL,
  simulated boolean NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id),
  card_id uuid NOT NULL REFERENCES cards(id),
  quote_id uuid NOT NULL UNIQUE REFERENCES quotes(id),
  idempotency_key text NOT NULL,
  state text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','succeeded','failed','declined','reversed','refunded')),
  scenario text,
  decline_reason text,
  failure_code text,
  failure_message text,
  auth_ref text,
  settlement_ref text,
  capture_ref text,
  reversal_ref text,
  refund_ref text,
  auth_method text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX ON payments (user_id, created_at DESC);
CREATE INDEX ON payments (state);

CREATE TABLE payment_events (
  id bigserial PRIMARY KEY,
  payment_id uuid NOT NULL REFERENCES payments(id),
  from_state text,
  to_state text NOT NULL,
  actor text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON payment_events (payment_id, id);

CREATE TABLE ledger_entries (
  id bigserial PRIMARY KEY,
  entry_group uuid NOT NULL,
  payment_id uuid NOT NULL REFERENCES payments(id),
  kind text NOT NULL,
  account text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('debit','credit')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL,
  memo text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON ledger_entries (payment_id);
CREATE UNIQUE INDEX ledger_once_per_kind ON ledger_entries (payment_id, kind, account, direction);

CREATE TABLE webhook_events (
  id bigserial PRIMARY KEY,
  provider text NOT NULL,
  event_id text NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  result text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (provider, event_id)
);

CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  actor_type text NOT NULL,           -- user | admin | system | provider
  actor_id text,
  action text NOT NULL,
  target_type text,
  target_id text,
  ip text,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_logs (created_at DESC);

CREATE TABLE risk_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id),
  payment_id uuid REFERENCES payments(id),
  type text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('low','medium','high')),
  detail jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','resolved','dismissed')),
  resolved_by uuid,
  resolution_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  payment_id uuid REFERENCES payments(id),
  category text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE support_messages (
  id bigserial PRIMARY KEY,
  ticket_id uuid NOT NULL REFERENCES support_tickets(id),
  author_type text NOT NULL CHECK (author_type IN ('user','admin')),
  author_id uuid NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON notifications (user_id, created_at DESC);

CREATE TABLE admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  role text NOT NULL CHECK (role IN ('viewer','support','compliance','admin')),
  password_hash text NOT NULL,
  failed_attempts int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES admin_users(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE lab_overrides (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  scenario text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reconciliation_runs (
  id bigserial PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  triggered_by text NOT NULL,
  summary jsonb NOT NULL DEFAULT '{}'
);

-- Simulated provider-side records (DEMO MODE ONLY). These stand in for the bank's own systems so
-- status inquiries, idempotency and delayed webhooks behave like a real integration.
CREATE TABLE sim_provider_ops (
  id bigserial PRIMARY KEY,
  kind text NOT NULL,                 -- card_auth | card_capture | card_void | card_refund | khqr_transfer
  reference text NOT NULL,            -- our idempotency reference
  provider_ref text NOT NULL,
  status text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, reference)
);
CREATE TABLE sim_scheduled_webhooks (
  id bigserial PRIMARY KEY,
  due_at timestamptz NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  delivered_at timestamptz
);

-- Immutability: financial and audit records are append-only, enforced by the database itself.
CREATE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not permitted: records are append-only', TG_OP, TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER ledger_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON ledger_entries FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER events_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON payment_events FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

-- Payments: amounts live on the immutable quote; identity columns on the payment can never change,
-- and state may only move along the documented state machine.
CREATE FUNCTION guard_payment_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE allowed text[];
BEGIN
  IF NEW.id <> OLD.id OR NEW.user_id <> OLD.user_id OR NEW.card_id <> OLD.card_id OR NEW.quote_id <> OLD.quote_id
     OR NEW.reference <> OLD.reference OR NEW.environment <> OLD.environment OR NEW.simulated <> OLD.simulated
     OR NEW.idempotency_key <> OLD.idempotency_key OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'immutable payment column modified' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.state <> OLD.state THEN
    allowed := CASE OLD.state
      WHEN 'created' THEN ARRAY['authorizing','failed']
      WHEN 'authorizing' THEN ARRAY['authorized','declined','authorization_unknown','failed']
      WHEN 'authorization_unknown' THEN ARRAY['authorized','declined','failed']
      WHEN 'authorized' THEN ARRAY['settling','reversing']
      WHEN 'settling' THEN ARRAY['capturing','settlement_unknown','reversing']
      WHEN 'settlement_unknown' THEN ARRAY['capturing','reversing']
      WHEN 'capturing' THEN ARRAY['succeeded','capture_pending']
      WHEN 'capture_pending' THEN ARRAY['succeeded']
      WHEN 'reversing' THEN ARRAY['reversed']
      WHEN 'succeeded' THEN ARRAY['refunded']
      ELSE ARRAY[]::text[] END;
    IF NOT (NEW.state = ANY(allowed)) THEN
      RAISE EXCEPTION 'illegal payment state transition % -> %', OLD.state, NEW.state USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payments_guard BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION guard_payment_update();
CREATE TRIGGER payments_no_delete BEFORE DELETE OR TRUNCATE ON payments FOR EACH STATEMENT EXECUTE FUNCTION forbid_mutation();

CREATE FUNCTION guard_quote_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'consumed_at') <> (to_jsonb(OLD) - 'consumed_at') THEN
    RAISE EXCEPTION 'quotes are immutable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER quotes_guard BEFORE UPDATE ON quotes FOR EACH ROW EXECUTE FUNCTION guard_quote_update();
