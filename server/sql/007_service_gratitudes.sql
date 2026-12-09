CREATE TABLE IF NOT EXISTS service_gratitudes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consultant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chamber_id UUID REFERENCES chambers(id) ON DELETE SET NULL,
  message VARCHAR(2000) NOT NULL CHECK (length(trim(message)) >= 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT service_gratitudes_one_per_request UNIQUE(request_id, client_id)
);

CREATE INDEX IF NOT EXISTS service_gratitudes_consultant_created_idx
  ON service_gratitudes(consultant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS service_gratitudes_chamber_created_idx
  ON service_gratitudes(chamber_id, created_at DESC);
