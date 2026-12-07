-- 208_wealth_brokerages.sql — brokerage connections through Plaid Investments (Robinhood, Schwab, Fidelity, Vanguard
-- and others). Each connection's positions and cash become lines in Investments & AUM (import key plaid:...), refreshed
-- daily and on demand. Kept apart from bank connections so a brokerage balance is never counted as cash at bank.
BEGIN;
CREATE TABLE IF NOT EXISTS wealth.brokerage_links (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid        NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  item_id          text        NOT NULL UNIQUE,
  access_token_enc text        NOT NULL,
  institution      text,
  entity_id        uuid        REFERENCES core.entities(id) ON DELETE SET NULL,
  wm_client_id     uuid        REFERENCES wm.clients(id) ON DELETE SET NULL,
  status           text        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'error')),
  error            text        CHECK (error IS NULL OR length(error) <= 500),
  last_sync        timestamptz,
  positions        int         NOT NULL DEFAULT 0,
  created_by       uuid        REFERENCES core.users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now());
ALTER TABLE wealth.brokerage_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON wealth.brokerage_links;
CREATE POLICY tenant_isolation ON wealth.brokerage_links USING (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass()) WITH CHECK (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass());
GRANT SELECT, INSERT, UPDATE, DELETE ON wealth.brokerage_links TO aidi_os_app;
COMMIT;
