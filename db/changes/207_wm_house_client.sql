-- 207_wm_house_client.sql — the family's own account at Aidi Wealth ("house" client, e.g. Aidi Family). Its holdings
-- belong in Investments & AUM under "Aidi Wealth: Main Fund" (counted in family NAV and in AUM), not under client
-- assets advised for third parties. Aidi Family is marked as the house client, and its existing holdings move.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
ALTER TABLE wm.clients ADD COLUMN IF NOT EXISTS house boolean NOT NULL DEFAULT false;
UPDATE wm.clients SET house = true WHERE regexp_replace(lower(name), '[^a-z0-9]', '', 'g') IN ('aidifamily', 'theaidifamily') AND NOT house;
UPDATE wealth.holdings h SET section = 'wealth', in_nav = true, in_aum = true, updated_at = now()
  FROM wm.clients c WHERE c.id = h.wm_client_id AND c.house AND h.section = 'client';
SELECT name AS house_client FROM wm.clients WHERE house;
COMMIT;
