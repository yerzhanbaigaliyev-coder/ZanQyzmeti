-- 020: retain a historical record when a professional voluntarily leaves a chamber.
ALTER TABLE chamber_memberships DROP CONSTRAINT IF EXISTS chamber_memberships_status_check;
ALTER TABLE chamber_memberships
  ADD CONSTRAINT chamber_memberships_status_check
  CHECK (status IN ('REQUESTED','INVITED','ACTIVE','REJECTED','LEFT'));
