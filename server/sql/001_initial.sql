CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(180) NOT NULL,
  phone VARCHAR(32) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('CLIENT', 'CONSULTANT', 'CHAMBER', 'ADMIN')),
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  chamber_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chambers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(220) NOT NULL,
  region VARCHAR(160) NOT NULL,
  phone VARCHAR(32),
  email VARCHAR(180),
  registry_number VARCHAR(100),
  registry_verified BOOLEAN NOT NULL DEFAULT FALSE,
  registry_source TEXT,
  registry_checked_at TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACTIVE', 'INACTIVE')),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_chamber_id_fkey') THEN
    ALTER TABLE users ADD CONSTRAINT users_chamber_id_fkey
      FOREIGN KEY (chamber_id) REFERENCES chambers(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS consultant_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  chamber_id UUID REFERENCES chambers(id) ON DELETE SET NULL,
  registration_number VARCHAR(100),
  region VARCHAR(160),
  experience_years INTEGER NOT NULL DEFAULT 0 CHECK (experience_years BETWEEN 0 AND 60),
  specialties TEXT[] NOT NULL DEFAULT '{}',
  bio VARCHAR(3000) NOT NULL DEFAULT '',
  verification_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  membership_status VARCHAR(20) NOT NULL DEFAULT 'NONE'
    CHECK (membership_status IN ('NONE', 'REQUESTED', 'INVITED', 'ACTIVE', 'REJECTED')),
  verification_note TEXT,
  verified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chamber_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chamber_id UUID NOT NULL REFERENCES chambers(id) ON DELETE CASCADE,
  consultant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  initiated_by UUID NOT NULL REFERENCES users(id),
  status VARCHAR(20) NOT NULL DEFAULT 'REQUESTED'
    CHECK (status IN ('REQUESTED', 'INVITED', 'ACTIVE', 'REJECTED')),
  message TEXT,
  decision_note TEXT,
  decided_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(chamber_id, consultant_id)
);
CREATE INDEX IF NOT EXISTS chamber_memberships_chamber_status_idx
  ON chamber_memberships(chamber_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS chamber_memberships_consultant_idx
  ON chamber_memberships(consultant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS service_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES users(id),
  title VARCHAR(220) NOT NULL,
  description TEXT NOT NULL,
  category VARCHAR(100) NOT NULL,
  budget_min NUMERIC(12,2),
  budget_max NUMERIC(12,2),
  region VARCHAR(160),
  service_format VARCHAR(20) NOT NULL DEFAULT 'ANY'
    CHECK (service_format IN ('ONLINE', 'OFFLINE', 'ANY')),
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'ASSIGNED', 'CLOSED', 'CANCELLED')),
  assigned_consultant_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (budget_min IS NULL OR budget_min >= 0),
  CHECK (budget_max IS NULL OR budget_max >= 0),
  CHECK (budget_min IS NULL OR budget_max IS NULL OR budget_max >= budget_min)
);

CREATE INDEX IF NOT EXISTS service_requests_open_created_idx ON service_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS service_requests_client_idx ON service_requests(client_id, created_at DESC);

CREATE TABLE IF NOT EXISTS proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  consultant_id UUID NOT NULL REFERENCES users(id),
  price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
  message VARCHAR(2000) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(request_id, consultant_id)
);
CREATE INDEX IF NOT EXISTS proposals_request_idx ON proposals(request_id, created_at);

CREATE TABLE IF NOT EXISTS complaints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES users(id),
  respondent_consultant_id UUID NOT NULL REFERENCES users(id),
  chamber_id UUID NOT NULL REFERENCES chambers(id),
  request_id UUID REFERENCES service_requests(id) ON DELETE SET NULL,
  subject VARCHAR(220) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'NEW'
    CHECK (status IN ('NEW', 'UNDER_REVIEW', 'RESOLVED', 'REJECTED')),
  resolution TEXT,
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS complaints_chamber_idx ON complaints(chamber_id, created_at DESC);
CREATE INDEX IF NOT EXISTS complaints_client_idx ON complaints(client_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id VARCHAR(80),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs(created_at DESC);
