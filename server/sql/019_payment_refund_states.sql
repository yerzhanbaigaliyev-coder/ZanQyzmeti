-- 019: track clearing and refund states for online service payments.
ALTER TABLE service_payments
  ADD COLUMN IF NOT EXISTS provider_status VARCHAR(30),
  ADD COLUMN IF NOT EXISTS clearing_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(12,2) NOT NULL DEFAULT 0;

ALTER TABLE service_payments DROP CONSTRAINT IF EXISTS service_payments_status_check;
ALTER TABLE service_payments ADD CONSTRAINT service_payments_status_check
  CHECK (status IN ('PENDING','SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED','FAILED','CANCELLED'));
