-- 015: persistent read receipts for service chat messages.
CREATE TABLE IF NOT EXISTS service_message_reads (
  message_id UUID NOT NULL REFERENCES service_messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_service_message_reads_user
  ON service_message_reads(user_id, read_at DESC);
