-- 237_business_switches.sql — Aidi Business and Aidi Money: operating entities, internal test accounts with their own
-- switch overrides, and every wallet movement tagged with the entity operating it and the company it belongs to.

-- Operating entities: who runs each product in each country. Staff add one (e.g. a future US licensed subsidiary) and
-- assign features to it in Wealth → Settings, with no code change. One default per country carries new movements.
CREATE TABLE IF NOT EXISTS wm.operating_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  country text NOT NULL CHECK (country IN ('US','NG')),
  parent text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','planned','retired')),
  is_default boolean NOT NULL DEFAULT false,
  features text[] NOT NULL DEFAULT '{}',
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);
CREATE UNIQUE INDEX IF NOT EXISTS operating_entities_default ON wm.operating_entities (organization_id, country) WHERE is_default AND status = 'active';
ALTER TABLE wm.operating_entities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON wm.operating_entities;
CREATE POLICY tenant_isolation ON wm.operating_entities USING (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass()) WITH CHECK (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass());
GRANT SELECT, INSERT, UPDATE, DELETE ON wm.operating_entities TO aidi_os_app;

-- The two operators today, for the org that runs Aidi Wealth (the internal workspace).
INSERT INTO wm.operating_entities (organization_id, name, country, parent, status, is_default, features)
SELECT o.id, x.name, x.country, x.parent, 'active', true, x.features
FROM core.organizations o
CROSS JOIN (VALUES ('Aidi Wealth LLC', 'US', 'Aidi Ventures LLC', ARRAY['aidi','aidi_business','aidi_money','advice','managed']),
                   ('Aidi Technology Limited', 'NG', 'Aidi Ventures LLC', ARRAY['aidi','aidi_business','aidi_money','advice','managed','treasury'])) AS x(name, country, parent, features)
WHERE o.plan_code = 'internal'
ON CONFLICT (organization_id, name) DO NOTHING;

-- Internal test accounts: the only accounts whose switches can differ from the country's settings.
ALTER TABLE wm.clients ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;
ALTER TABLE wm.clients ADD COLUMN IF NOT EXISTS flags jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Ledger tags.
ALTER TABLE wm.wallet_txns ADD COLUMN IF NOT EXISTS entity text;
ALTER TABLE wm.wallet_txns ADD COLUMN IF NOT EXISTS company_org_id uuid;
CREATE OR REPLACE FUNCTION wm.txn_tag() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.entity IS NULL OR NEW.company_org_id IS NULL THEN
    SELECT coalesce(NEW.entity, e.name, CASE c.country WHEN 'NG' THEN 'Aidi Technology Limited' ELSE 'Aidi Wealth LLC' END), coalesce(NEW.company_org_id, c.finvry_org_id)
      INTO NEW.entity, NEW.company_org_id
      FROM wm.clients c LEFT JOIN wm.operating_entities e ON e.organization_id = c.organization_id AND e.country = c.country AND e.is_default AND e.status = 'active'
     WHERE c.id = NEW.client_id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS wallet_txns_tag ON wm.wallet_txns;
CREATE TRIGGER wallet_txns_tag BEFORE INSERT ON wm.wallet_txns FOR EACH ROW EXECUTE FUNCTION wm.txn_tag();
-- History: US company (Aidi Business) movements before today stay under Aidi Ventures LLC, which contracted them then.
UPDATE wm.wallet_txns t SET entity = CASE WHEN c.country = 'NG' THEN 'Aidi Technology Limited' WHEN c.finvry_org_id IS NOT NULL THEN 'Aidi Ventures LLC' ELSE 'Aidi Wealth LLC' END, company_org_id = c.finvry_org_id
  FROM wm.clients c WHERE c.id = t.client_id AND t.entity IS NULL;
CREATE INDEX IF NOT EXISTS wallet_txns_company ON wm.wallet_txns (company_org_id) WHERE company_org_id IS NOT NULL;

-- Money providers: a client can be moved from their country's default provider to the backup (admin, audited).
ALTER TABLE wm.clients ADD COLUMN IF NOT EXISTS provider_override text CHECK (provider_override IN ('bitgo','bridge','busha','nomba'));
-- Fincra is gone: naira accounts are Nomba's; the old provider column name goes.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'wm' AND table_name = 'virtual_accounts' AND column_name = 'fincra_id') THEN
    ALTER TABLE wm.virtual_accounts RENAME COLUMN fincra_id TO provider_ref;
  END IF;
END $$;
