-- 013 membership dues reminders and chamber performance reporting
ALTER TABLE chamber_memberships
  ADD COLUMN IF NOT EXISTS dues_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS next_due_date DATE,
  ADD COLUMN IF NOT EXISTS last_paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS dues_note VARCHAR(500);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chamber_memberships_dues_amount_check') THEN
    ALTER TABLE chamber_memberships ADD CONSTRAINT chamber_memberships_dues_amount_check
      CHECK (dues_amount IS NULL OR dues_amount >= 0);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS chamber_memberships_due_date_idx
  ON chamber_memberships(chamber_id,next_due_date) WHERE status='ACTIVE';
