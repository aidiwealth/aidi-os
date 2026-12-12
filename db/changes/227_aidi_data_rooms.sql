-- 227_aidi_data_rooms.sql — Aidi OS gets data rooms (Funds & LPs → Data rooms), the same rooms Finvry companies use, so
-- the investor page can show "Open data room". Adds the fundraising module to Aidi OS workspaces and lets GP2 use it
-- where the Modules page saved roles for it. Safe to run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
UPDATE core.organizations SET settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('extra_modules',
  coalesce(settings->'extra_modules', '[]'::jsonb) || '["fundraising"]'::jsonb)
 WHERE kind <> 'company' AND NOT (coalesce(settings->'extra_modules', '[]'::jsonb) ? 'fundraising');
UPDATE core.organizations SET settings = jsonb_set(settings, '{module_roles,fundraising}', (settings->'module_roles'->'fundraising') || '["gp2"]'::jsonb)
 WHERE kind <> 'company' AND jsonb_typeof(settings->'module_roles'->'fundraising') = 'array' AND NOT (settings->'module_roles'->'fundraising' ? 'gp2');
SELECT name AS workspace, settings->'extra_modules' AS extra_modules FROM core.organizations WHERE kind <> 'company';
COMMIT;
