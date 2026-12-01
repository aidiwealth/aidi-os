-- A deal's deck can be an uploaded file (PDF or image, e.g. a YC one-pager) instead of a link. The file is a document
-- in R2 like any other; the deal points at it, and so does a pitch made from the deal (screening reads it).
BEGIN;
ALTER TABLE deals.deals ADD COLUMN IF NOT EXISTS deck_document_id uuid REFERENCES core.documents(id) ON DELETE SET NULL;
ALTER TABLE deals.pitches ADD COLUMN IF NOT EXISTS deck_document_id uuid REFERENCES core.documents(id) ON DELETE SET NULL;
COMMIT;
