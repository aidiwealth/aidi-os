-- 228_campaigns.sql — email campaigns (marketing) built on the investor update system: a campaign is an update with
-- kind 'campaign', sent to audiences (team, GPs, LPs, pitch founders, portfolio, wealth clients, Wi-Fi guests, CRM,
-- Finvry users…) rather than as an LP report. Campaign sends are kept by email (not as investors), so marketing
-- lists never mix into LPs. Bounces, complaints and unsubscribes go on a suppression list that every campaign skips.
-- Safe to run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
ALTER TABLE financials.updates ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'update';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'updates_kind_check') THEN
    ALTER TABLE financials.updates ADD CONSTRAINT updates_kind_check CHECK (kind IN ('update', 'campaign')); END IF;
END $$;
ALTER TABLE financials.updates ADD COLUMN IF NOT EXISTS send_state text CHECK (send_state IS NULL OR send_state IN ('sending', 'done'));
CREATE INDEX IF NOT EXISTS updates_kind ON financials.updates (organization_id, kind);
ALTER TABLE financials.update_sends ALTER COLUMN investor_id DROP NOT NULL;
ALTER TABLE financials.update_sends ADD COLUMN IF NOT EXISTS email text CHECK (email IS NULL OR length(email) <= 254);
ALTER TABLE financials.update_sends ADD COLUMN IF NOT EXISTS name text CHECK (name IS NULL OR length(name) <= 200);
ALTER TABLE financials.update_sends ADD COLUMN IF NOT EXISTS unsubscribed_at timestamptz;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'update_sends_who') THEN
    ALTER TABLE financials.update_sends ADD CONSTRAINT update_sends_who CHECK (investor_id IS NOT NULL OR email IS NOT NULL); END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS update_sends_campaign_email ON financials.update_sends (update_id, email) WHERE investor_id IS NULL;
CREATE TABLE IF NOT EXISTS financials.email_suppressions (
  organization_id uuid NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (email = lower(email) AND length(email) <= 254),
  reason text NOT NULL CHECK (reason IN ('unsubscribed', 'bounced', 'complained', 'manual')),
  update_id uuid REFERENCES financials.updates(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, email));
ALTER TABLE financials.email_suppressions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON financials.email_suppressions;
CREATE POLICY tenant_isolation ON financials.email_suppressions USING (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass()) WITH CHECK (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass());
GRANT SELECT, INSERT, UPDATE, DELETE ON financials.email_suppressions TO aidi_os_app;
COMMIT;
