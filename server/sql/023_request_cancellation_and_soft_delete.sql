-- 023_request_cancellation_and_soft_delete.sql
-- Keep audit history while allowing clients to hide requests that were never accepted.
ALTER TABLE service_requests
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS service_requests_visible_client_idx
  ON service_requests(client_id, created_at DESC)
  WHERE deleted_at IS NULL;
