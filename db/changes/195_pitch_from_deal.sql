-- A pitch made from a pipeline deal carries everything the deal says: the full About and Traction (as long as the
-- deal allows, written in the editor) and the other company details (city, founded, model, team size, investors,
-- valuation, LinkedIn, and which details came from AI and are unchecked).
BEGIN;
ALTER TABLE deals.pitches ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object');
ALTER TABLE deals.pitches DROP CONSTRAINT IF EXISTS pitches_description_check;
ALTER TABLE deals.pitches ADD CONSTRAINT pitches_description_check CHECK (length(description) BETWEEN 1 AND 10000);
ALTER TABLE deals.pitches DROP CONSTRAINT IF EXISTS pitches_traction_check;
ALTER TABLE deals.pitches ADD CONSTRAINT pitches_traction_check CHECK (length(traction) <= 5000);
COMMIT;
