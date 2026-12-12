-- 026: direct client-to-chamber inquiries, separate from complaints against individual professionals.
CREATE TABLE IF NOT EXISTS chamber_inquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chamber_id UUID NOT NULL REFERENCES chambers(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject VARCHAR(180) NOT NULL,
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 10 AND 5000),
  status VARCHAR(20) NOT NULL DEFAULT 'NEW'
    CHECK (status IN ('NEW','ANSWERED','CLOSED')),
  chamber_response TEXT,
  responded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS chamber_inquiries_chamber_created_idx
  ON chamber_inquiries(chamber_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS chamber_inquiries_client_created_idx
  ON chamber_inquiries(client_id, created_at DESC);
