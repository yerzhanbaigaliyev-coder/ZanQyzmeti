-- 024: private attachments in one-to-one professional chats.
CREATE TABLE IF NOT EXISTS direct_message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  direct_message_id UUID NOT NULL UNIQUE REFERENCES direct_messages(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES direct_conversations(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_name VARCHAR(180) NOT NULL,
  mime_type VARCHAR(80) NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  storage_path TEXT NOT NULL UNIQUE,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 6291456),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_direct_message_attachments_conversation
  ON direct_message_attachments(conversation_id, created_at DESC);
