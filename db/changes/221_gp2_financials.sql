-- 221_gp2_financials.sql — the companies whose books GP2 can open in Financials: Aidi Ventures Management, Aidi
-- Ventures GP, Aidi Ventures Fund I and the Angel Fund (matched by name). Kept in the workspace settings as
-- gp2_financial_entities; it prints every company so the matches can be checked. Safe to run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
CREATE TEMP TABLE g ON COMMIT DROP AS
SELECT e.id, e.organization_id AS org, e.name FROM core.entities e JOIN core.organizations o ON o.id = e.organization_id
 WHERE o.kind <> 'company' AND e.status <> 'closed'
   AND (e.name ~* 'ventures?\s.*management' OR e.name ~* 'ventures?\s.*\mgp\M' OR e.name ~* 'fund\s*(i|1)\M' OR e.name ~* 'angel\s*fund');
SELECT e.name AS company, e.kind, CASE WHEN g.id IS NOT NULL THEN 'yes' ELSE '' END AS gp2_sees_books
  FROM core.entities e JOIN core.organizations o ON o.id = e.organization_id LEFT JOIN g ON g.id = e.id
 WHERE o.kind <> 'company' AND e.status <> 'closed' ORDER BY 3 DESC, 1;
UPDATE core.organizations o SET settings = jsonb_set(coalesce(o.settings, '{}'::jsonb), '{gp2_financial_entities}',
  coalesce((SELECT jsonb_agg(g.id::text) FROM g WHERE g.org = o.id), '[]'::jsonb))
 WHERE o.kind <> 'company';
COMMIT;
