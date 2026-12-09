-- 006_chat_and_all_profile_documents.sql
ALTER TABLE profile_documents DROP CONSTRAINT IF EXISTS profile_documents_owner_type_check;
ALTER TABLE profile_documents ADD CONSTRAINT profile_documents_owner_type_check
  CHECK (owner_type IN ('CLIENT','CHAMBER','CONSULTANT'));

CREATE TABLE IF NOT EXISTS service_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body VARCHAR(5000) NOT NULL CHECK (length(trim(body)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS service_messages_request_created_idx
  ON service_messages(request_id,created_at);
