-- Aidi Haven guest Wi-Fi sign-ins (aidihaven.com/freewifi): kept in the rentals workspace so the team can see and
-- contact guests. Kept indefinitely unless an admin sets a retention period (settings.rentals_wifi_keep_days).
BEGIN;
CREATE TABLE IF NOT EXISTS rentals.wifi_signins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  email text NOT NULL CHECK (length(email) BETWEEN 3 AND 200),
  phone text NOT NULL CHECK (length(phone) BETWEEN 1 AND 40),
  page text NOT NULL DEFAULT 'freewifi' CHECK (page IN ('freewifi', 'freewifi2', 'wifi2')),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS rentals_wifi_signins_at ON rentals.wifi_signins (organization_id, created_at DESC);
ALTER TABLE rentals.wifi_signins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON rentals.wifi_signins;
CREATE POLICY tenant_isolation ON rentals.wifi_signins USING (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass()) WITH CHECK (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass());
GRANT SELECT, INSERT, UPDATE, DELETE ON rentals.wifi_signins TO aidi_os_app;
COMMIT;
