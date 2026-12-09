DO $$
DECLARE constraint_row RECORD;
BEGIN
  FOR constraint_row IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'service_reviews'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%rating%'
  LOOP
    EXECUTE format('ALTER TABLE service_reviews DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END $$;

ALTER TABLE service_reviews
  ADD CONSTRAINT service_reviews_rating_range_check CHECK (rating BETWEEN 0 AND 10);
