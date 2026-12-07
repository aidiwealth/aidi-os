-- 206_wm_ng_entity.sql — Aidi Wealth in Nigeria is operated by Aidi Technology Limited (Aidi Finance Limited was never
-- formed). Nigerian wealth clients, their fees and the fee journal lines that pointed at Aidi Finance Limited move to
-- Aidi Technology Limited in the same workspace. The Aidi Finance Limited company record itself is left alone.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
WITH m AS (
  SELECT f.id AS old_id, t.id AS new_id FROM core.entities f
    JOIN core.entities t ON t.organization_id = f.organization_id AND regexp_replace(lower(t.name), '[^a-z0-9]', '', 'g') = 'aiditechnologylimited'
   WHERE regexp_replace(lower(f.name), '[^a-z0-9]', '', 'g') = 'aidifinancelimited')
, c AS (UPDATE wm.clients x SET entity_id = m.new_id FROM m WHERE x.entity_id = m.old_id RETURNING x.id)
, fe AS (UPDATE wm.fees x SET entity_id = m.new_id FROM m WHERE x.entity_id = m.old_id RETURNING x.id)
, j AS (UPDATE finance.journal x SET entity_id = m.new_id FROM m WHERE x.entity_id = m.old_id AND x.wm_fee_id IS NOT NULL RETURNING x.id)
SELECT (SELECT count(*) FROM c) AS clients_moved, (SELECT count(*) FROM fe) AS fees_moved, (SELECT count(*) FROM j) AS journal_lines_moved;
-- Nigerian clients with no company yet get Aidi Technology Limited.
UPDATE wm.clients x SET entity_id = t.id FROM core.entities t
 WHERE x.country = 'NG' AND x.entity_id IS NULL AND t.organization_id = x.organization_id AND regexp_replace(lower(t.name), '[^a-z0-9]', '', 'g') = 'aiditechnologylimited';
COMMIT;
