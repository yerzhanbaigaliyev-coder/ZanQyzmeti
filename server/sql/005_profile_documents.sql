-- 005_profile_documents.sql
CREATE TABLE IF NOT EXISTS profile_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type VARCHAR(20) NOT NULL CHECK (owner_type IN ('CHAMBER','CONSULTANT')),
  owner_id UUID NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  document_name VARCHAR(180) NOT NULL,
  mime_type VARCHAR(80) NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  storage_path TEXT NOT NULL UNIQUE,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 6291456),
  visibility VARCHAR(20) NOT NULL DEFAULT 'PUBLIC' CHECK (visibility IN ('PUBLIC','PRIVATE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS profile_documents_owner_idx
  ON profile_documents(owner_type, owner_id, created_at DESC);
