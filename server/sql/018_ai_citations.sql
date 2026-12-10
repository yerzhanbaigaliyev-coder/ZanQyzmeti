-- 018: keep the official web sources attached to each AI response.
ALTER TABLE ai_messages
  ADD COLUMN IF NOT EXISTS citations JSONB NOT NULL DEFAULT '[]'::jsonb;
