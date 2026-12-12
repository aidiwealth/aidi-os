-- 225_ai_caps.sql — per-person AI limits on Aidi OS. Each AI run records who ran it (app.user_id, set by the app on
-- every connection), and admins set a daily or weekly token limit per role (Team → Access → AI limits;
-- settings.ai_caps). Starting limits for workspaces that have none yet: admins, GPs and family unlimited; others
-- limited per day. Safe to run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
ALTER TABLE core.ai_runs ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES core.users(id) ON DELETE SET NULL;
ALTER TABLE core.ai_runs ALTER COLUMN user_id SET DEFAULT nullif(current_setting('app.user_id', true), '')::uuid;
CREATE INDEX IF NOT EXISTS ai_runs_user_idx ON core.ai_runs (organization_id, user_id, created_at DESC);
UPDATE core.organizations SET settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('ai_caps', '{
  "gp2": {"tokens": 300000, "period": "day"}, "team": {"tokens": 300000, "period": "day"},
  "adviser": {"tokens": 100000, "period": "day"}, "founder": {"tokens": 100000, "period": "day"},
  "investor": {"tokens": 50000, "period": "day"}, "client": {"tokens": 50000, "period": "day"},
  "wealth_client": {"tokens": 50000, "period": "day"}, "services": {"tokens": 300000, "period": "day"}}'::jsonb)
 WHERE kind <> 'company' AND NOT (coalesce(settings, '{}'::jsonb) ? 'ai_caps');
SELECT name AS workspace, settings->'ai_caps' AS ai_limits FROM core.organizations WHERE kind <> 'company';
COMMIT;
