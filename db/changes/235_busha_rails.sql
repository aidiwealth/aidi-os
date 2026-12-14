-- 235_busha_rails.sql — Nigeria: naira in and out through Busha, with every client's coins kept in BitGo.
-- Each vault gets the network name Busha uses (TRX, ETH…) and one BitGo address that Busha sends bought coins to.
ALTER TABLE wm.crypto_vaults ADD COLUMN IF NOT EXISTS busha_network text CHECK (busha_network IS NULL OR busha_network ~ '^[A-Z0-9_]{2,12}$');
ALTER TABLE wm.crypto_vaults ADD COLUMN IF NOT EXISTS busha_inbound text CHECK (busha_inbound IS NULL OR length(busha_inbound) BETWEEN 20 AND 120);
-- A client's Nigerian bank accounts for cashing out (Busha recipients; only the last four digits are kept here).
CREATE TABLE IF NOT EXISTS wm.ng_banks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES wm.clients(id) ON DELETE CASCADE, busha_recipient_id text NOT NULL,
  bank_name text NOT NULL, bank_code text NOT NULL, account_last4 text NOT NULL CHECK (account_last4 ~ '^[0-9]{4}$'), account_name text NOT NULL,
  created_by uuid, created_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz);
CREATE INDEX IF NOT EXISTS ng_banks_client ON wm.ng_banks (client_id) WHERE removed_at IS NULL;
ALTER TABLE wm.ng_banks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON wm.ng_banks;
CREATE POLICY tenant_isolation ON wm.ng_banks USING (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass()) WITH CHECK (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass());
GRANT SELECT, INSERT, UPDATE, DELETE ON wm.ng_banks TO aidi_os_app;
