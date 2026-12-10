-- 021: private one-to-one conversations and complaint chat read receipts.
CREATE TABLE IF NOT EXISTS direct_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_one_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  participant_two_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT direct_conversations_distinct_participants CHECK (participant_one_id <> participant_two_id),
  CONSTRAINT direct_conversations_ordered_pair CHECK (participant_one_id < participant_two_id),
  CONSTRAINT direct_conversations_unique_pair UNIQUE (participant_one_id, participant_two_id)
);

CREATE INDEX IF NOT EXISTS idx_direct_conversations_participant_one
  ON direct_conversations(participant_one_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_direct_conversations_participant_two
  ON direct_conversations(participant_two_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS direct_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES direct_conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  recipient_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ,
  CONSTRAINT direct_messages_distinct_participants CHECK (sender_id <> recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_direct_messages_conversation_created
  ON direct_messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_direct_messages_unread
  ON direct_messages(recipient_id, read_at) WHERE read_at IS NULL;

CREATE TABLE IF NOT EXISTS complaint_message_reads (
  message_id UUID NOT NULL REFERENCES complaint_messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_complaint_message_reads_user
  ON complaint_message_reads(user_id, read_at DESC);
