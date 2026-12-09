-- 002_service_lifecycle.sql
-- Adds profile photos, service terms, mutual completion, ratings and profile feedback.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE chambers ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE consultant_profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;

ALTER TABLE service_requests
  ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payment_method VARCHAR(20),
  ADD COLUMN IF NOT EXISTS payment_timing VARCHAR(20);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_requests_payment_method_check') THEN
    ALTER TABLE service_requests ADD CONSTRAINT service_requests_payment_method_check
      CHECK (payment_method IS NULL OR payment_method IN ('BANK_TRANSFER','CASH'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_requests_payment_timing_check') THEN
    ALTER TABLE service_requests ADD CONSTRAINT service_requests_payment_timing_check
      CHECK (payment_timing IS NULL OR payment_timing IN ('BEFORE','AFTER','MILESTONE'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS service_agreements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL UNIQUE REFERENCES service_requests(id),
  client_id UUID NOT NULL REFERENCES users(id),
  consultant_id UUID NOT NULL REFERENCES users(id),
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  currency VARCHAR(3) NOT NULL DEFAULT 'KZT',
  payment_method VARCHAR(20) NOT NULL CHECK (payment_method IN ('BANK_TRANSFER','CASH')),
  payment_timing VARCHAR(20) NOT NULL CHECK (payment_timing IN ('BEFORE','AFTER','MILESTONE')),
  start_at TIMESTAMPTZ NOT NULL,
  deadline_at TIMESTAMPTZ NOT NULL,
  work_list JSONB NOT NULL DEFAULT '[]'::jsonb,
  client_requirements TEXT NOT NULL,
  additional_terms TEXT NOT NULL DEFAULT '',
  template_version VARCHAR(20) NOT NULL DEFAULT 'KZ-LEGAL-SERVICE-1.0',
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','PENDING_ACCEPTANCE','ACTIVE','COMPLETION_PENDING','COMPLETED','CANCELLED','DISPUTED')),
  client_accepted_at TIMESTAMPTZ,
  consultant_accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (deadline_at >= start_at)
);
CREATE INDEX IF NOT EXISTS service_agreements_client_idx ON service_agreements(client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS service_agreements_consultant_idx ON service_agreements(consultant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS service_completions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL UNIQUE REFERENCES service_agreements(id),
  initiated_by UUID NOT NULL REFERENCES users(id),
  completion_note TEXT NOT NULL DEFAULT '',
  client_confirmed_at TIMESTAMPTZ,
  consultant_confirmed_at TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','CONFIRMED','DISPUTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS service_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES service_requests(id),
  reviewer_id UUID NOT NULL REFERENCES users(id),
  subject_id UUID NOT NULL REFERENCES users(id),
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment VARCHAR(2000) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(request_id, reviewer_id),
  CHECK (reviewer_id <> subject_id)
);
CREATE INDEX IF NOT EXISTS service_reviews_subject_idx ON service_reviews(subject_id, created_at DESC);

CREATE TABLE IF NOT EXISTS profile_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES service_requests(id),
  author_id UUID NOT NULL REFERENCES users(id),
  subject_id UUID NOT NULL REFERENCES users(id),
  comment VARCHAR(2000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(request_id, author_id),
  CHECK (author_id <> subject_id)
);
CREATE INDEX IF NOT EXISTS profile_comments_subject_idx ON profile_comments(subject_id, created_at DESC);

-- Deactivation preserves contractual/audit references while freeing the phone number.
-- The API must authenticate the owner and replace personal fields before marking SUSPENDED.
