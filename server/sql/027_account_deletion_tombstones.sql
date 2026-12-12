-- 027: account deletion tombstones.
-- Keep only an anonymized identity row so existing references can show when the profile was removed.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE chambers
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS users_deleted_at_idx
  ON users(deleted_at DESC) WHERE deleted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS chambers_deleted_at_idx
  ON chambers(deleted_at DESC) WHERE deleted_at IS NOT NULL;
