DO $$
DECLARE
  constraint_row RECORD;
  legacy_scale BOOLEAN := FALSE;
  definition TEXT;
BEGIN
  FOR constraint_row IN
    SELECT conname, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE conrelid = 'service_reviews'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%rating%'
  LOOP
    definition := constraint_row.definition;
    IF definition ILIKE '%rating >= 1%' AND definition ILIKE '%rating <= 5%' THEN
      legacy_scale := TRUE;
    END IF;
    EXECUTE format('ALTER TABLE service_reviews DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;

  -- Convert legacy 1–5 reviews to the equivalent 2–10 scale once only.
  IF legacy_scale THEN
    UPDATE service_reviews SET rating = rating * 2 WHERE rating BETWEEN 1 AND 5;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'service_reviews'::regclass
      AND conname = 'service_reviews_rating_range_check'
  ) THEN
    ALTER TABLE service_reviews
      ADD CONSTRAINT service_reviews_rating_range_check CHECK (rating BETWEEN 0 AND 10);
  END IF;
END $$;
