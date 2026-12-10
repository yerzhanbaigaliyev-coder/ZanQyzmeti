-- 022: read receipts for private chamber-to-member conversations.
CREATE TABLE IF NOT EXISTS chamber_consultant_message_reads (
  message_id UUID NOT NULL REFERENCES chamber_consultant_messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_chamber_consultant_message_reads_user
  ON chamber_consultant_message_reads(user_id, read_at DESC);
