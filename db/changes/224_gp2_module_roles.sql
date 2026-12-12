-- 224_gp2_module_roles.sql — workspaces whose admins set "who can use it" on the Modules page before GP2 existed kept
-- GP2 out of those areas (Bank & cash among them). Add GP2 to those saved choices for the areas GP2 is meant to have;
-- admins can untick it on the Modules page. Prints what changed. Safe to run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
CREATE TEMP TABLE c ON COMMIT DROP AS
SELECT o.id AS org, k.code FROM core.organizations o, jsonb_each(coalesce(o.settings->'module_roles', '{}'::jsonb)) AS k(code, roles)
 WHERE o.kind <> 'company' AND jsonb_typeof(k.roles) = 'array' AND NOT (k.roles ? 'gp2')
   AND k.code IN ('pitches', 'pipeline', 'portfolio', 'funds', 'analytics', 'tasks', 'meetings', 'contacts', 'updates', 'decks', 'investor_page', 'financials', 'documents', 'governance', 'banking');
SELECT code AS gp2_added_to FROM c ORDER BY code;
UPDATE core.organizations o SET settings = jsonb_set(o.settings, ARRAY['module_roles', c.code], (o.settings->'module_roles'->c.code) || '["gp2"]'::jsonb)
  FROM c WHERE c.org = o.id;
COMMIT;
