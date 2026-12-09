-- 004_complaint_response_and_deadlines.sql
-- A chamber must enter the review period and its legal/internal basis from its current approved rules.
-- The app does not label a generic number of days as a statutory deadline.
ALTER TABLE chambers
  ADD COLUMN IF NOT EXISTS complaint_review_days INTEGER,
  ADD COLUMN IF NOT EXISTS complaint_review_basis TEXT;

ALTER TABLE complaints
  ADD COLUMN IF NOT EXISTS consultant_response TEXT,
  ADD COLUMN IF NOT EXISTS consultant_response_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS decision_outcome VARCHAR(30),
  ADD COLUMN IF NOT EXISTS disciplinary_measure TEXT,
  ADD COLUMN IF NOT EXISTS corrective_action TEXT,
  ADD COLUMN IF NOT EXISTS response_due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS chamber_response_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'complaints_decision_outcome_check') THEN
    ALTER TABLE complaints ADD CONSTRAINT complaints_decision_outcome_check
      CHECK (decision_outcome IS NULL OR decision_outcome IN
        ('VIOLATION_CONFIRMED','NO_VIOLATION','CORRECTION_REQUIRED','REFERRED'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chambers_complaint_review_days_check') THEN
    ALTER TABLE chambers ADD CONSTRAINT chambers_complaint_review_days_check
      CHECK (complaint_review_days IS NULL OR complaint_review_days BETWEEN 1 AND 180);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS complaints_due_idx
  ON complaints(chamber_id, response_due_at)
  WHERE status IN ('NEW','UNDER_REVIEW');
