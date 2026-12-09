-- 008_chat_files_and_agreement_extensions.sql
-- Chat attachments are private and can only be opened by the two participants.
CREATE TABLE IF NOT EXISTS service_message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL UNIQUE REFERENCES service_messages(id) ON DELETE CASCADE,
  request_id UUID NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  file_name VARCHAR(180) NOT NULL,
  mime_type VARCHAR(80) NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  storage_path TEXT NOT NULL UNIQUE,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 6291456),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS service_message_attachments_request_idx
  ON service_message_attachments(request_id, created_at DESC);

CREATE TABLE IF NOT EXISTS service_agreement_extensions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL REFERENCES service_agreements(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES users(id),
  proposed_deadline TIMESTAMPTZ NOT NULL,
  reason VARCHAR(2000) NOT NULL CHECK (length(trim(reason)) >= 10),
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','REJECTED')),
  responded_by UUID REFERENCES users(id),
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS service_agreement_extensions_agreement_idx
  ON service_agreement_extensions(agreement_id, created_at DESC);
