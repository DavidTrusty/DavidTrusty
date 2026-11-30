-- Additive only: existing rows and accounts are untouched.
-- The currency the cardholder's bank bills them in, when they tell us. NULL = not specified.
ALTER TABLE cards ADD COLUMN IF NOT EXISTS billing_currency text;
