-- 223_gp2_entities.sql — GP2 represents Aidi Ventures Fund I, Aidi Ventures Fund I GP, LLC and Aidi Ventures Fund I
-- Management, LLC (matched by name, ignoring case and punctuation). Admins change the list on Team → Access →
-- Companies GP2 represents. Prints the companies it found. Safe to run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
CREATE TEMP TABLE g ON COMMIT DROP AS
SELECT e.id, e.organization_id AS org, e.name FROM core.entities e JOIN core.organizations o ON o.id = e.organization_id
 WHERE o.kind <> 'company' AND e.status <> 'closed'
   AND lower(regexp_replace(e.name, '[^a-zA-Z0-9]', '', 'g')) IN ('aidiventuresfundi', 'aidiventuresfundigpllc', 'aidiventuresfundimanagementllc', 'aidiventuresfundigp', 'aidiventuresfundimanagement');
SELECT name AS gp2_represents FROM g ORDER BY name;
UPDATE core.organizations o SET settings = jsonb_set(coalesce(o.settings, '{}'::jsonb), '{gp2_financial_entities}',
  coalesce((SELECT jsonb_agg(g.id::text) FROM g WHERE g.org = o.id), '[]'::jsonb))
 WHERE o.kind <> 'company';
COMMIT;
