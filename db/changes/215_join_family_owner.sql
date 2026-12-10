-- 215_join_family_owner.sql — The Gbolade Family (a private company, core.entities) and Aidi Family (the family's own
-- account at Aidi Wealth, the house client) are the same owner. In the Aidi OS organisation only:
--   * the house client is joined to the company (wm.clients.entity_id) and named "The Gbolade Family";
--   * brokerages connected for the company (Charles Schwab, Robinhood…) belong to the client too, so they keep syncing
--     into the client's holdings;
--   * every holding of either (except liabilities) moves to Aidi Wealth: Main Fund (counted in family NAV and in AUM)
--     under that one owner. Safe to run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
CREATE TEMP TABLE fam ON COMMIT DROP AS
  SELECT (SELECT id FROM core.organizations WHERE plan_code = 'internal' ORDER BY created_at LIMIT 1) AS org,
         (SELECT e.id FROM core.entities e WHERE e.organization_id = (SELECT id FROM core.organizations WHERE plan_code = 'internal' ORDER BY created_at LIMIT 1)
             AND lower(e.name) LIKE 'the gbolade family%' ORDER BY e.created_at LIMIT 1) AS ent,
         (SELECT c.id FROM wm.clients c WHERE c.organization_id = (SELECT id FROM core.organizations WHERE plan_code = 'internal' ORDER BY created_at LIMIT 1)
             AND c.house ORDER BY c.created_at LIMIT 1) AS cli;
SELECT (SELECT name FROM core.entities WHERE id = ent) AS company, (SELECT name FROM wm.clients WHERE id = cli) AS wealth_client FROM fam;
DO $$ BEGIN IF (SELECT ent IS NULL OR cli IS NULL FROM fam) THEN RAISE EXCEPTION 'Could not find both The Gbolade Family company and the house client (Aidi Family); nothing changed.'; END IF; END $$;
UPDATE wm.clients c SET entity_id = f.ent, name = 'The Gbolade Family' FROM fam f WHERE c.id = f.cli;
UPDATE wealth.brokerage_links b SET wm_client_id = f.cli FROM fam f WHERE b.entity_id = f.ent AND b.wm_client_id IS NULL;
UPDATE wealth.holdings h SET wm_client_id = f.cli, entity_id = f.ent, client_name = 'The Gbolade Family', section = 'wealth', in_nav = true, in_aum = true, updated_at = now()
  FROM fam f WHERE (h.entity_id = f.ent OR h.wm_client_id = f.cli) AND h.category <> 'liability' AND h.status <> 'sold';
SELECT section, count(*) AS holdings, round(sum(current_value)) AS value FROM wealth.holdings h, fam f WHERE h.wm_client_id = f.cli GROUP BY section;
COMMIT;
