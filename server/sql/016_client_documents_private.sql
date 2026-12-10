-- 016: client profile files are private by default.
-- Existing client-uploaded profile documents are made private to avoid public exposure.
UPDATE profile_documents
SET visibility = 'PRIVATE'
WHERE owner_type = 'CLIENT' AND visibility <> 'PRIVATE';
