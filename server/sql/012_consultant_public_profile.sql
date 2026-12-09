ALTER TABLE consultant_profiles
  ADD COLUMN IF NOT EXISTS office_address VARCHAR(300),
  ADD COLUMN IF NOT EXISTS service_id_number VARCHAR(80),
  ADD COLUMN IF NOT EXISTS public_status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE',
  ADD COLUMN IF NOT EXISTS membership_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS membership_certificate_document_id UUID REFERENCES profile_documents(id) ON DELETE SET NULL;

ALTER TABLE chamber_memberships
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;

UPDATE chamber_memberships
SET accepted_at=COALESCE(accepted_at,updated_at,created_at)
WHERE status='ACTIVE' AND accepted_at IS NULL;

UPDATE consultant_profiles cp
SET membership_accepted_at=COALESCE(cp.membership_accepted_at,cm.accepted_at,cp.updated_at)
FROM chamber_memberships cm
WHERE cm.consultant_id=cp.user_id AND cm.chamber_id=cp.chamber_id
  AND cm.status='ACTIVE' AND cp.membership_status='ACTIVE'
  AND cp.membership_accepted_at IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='consultant_profiles_public_status_check') THEN
    ALTER TABLE consultant_profiles ADD CONSTRAINT consultant_profiles_public_status_check
      CHECK (public_status IN ('AVAILABLE','BUSY','UNAVAILABLE'));
  END IF;
END $$;
