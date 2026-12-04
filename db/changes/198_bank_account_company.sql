-- Live bank accounts belong to a company one by one, and the same bank login connected twice no longer brings the
-- same accounts in twice.
--  plaid_accounts.entity_id: the company an account belongs to (else its connection's company, else the main one).
--  plaid_skipped: accounts a connection returned that are not used: "duplicate" (already connected in this
--   workspace, e.g. one Chase login for two companies) or "removed" (taken out by hand). skip = false means the person
--   chose to use it after all, so it is never skipped again.
BEGIN;
ALTER TABLE banking.plaid_accounts ADD COLUMN IF NOT EXISTS entity_id uuid REFERENCES core.entities(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS banking.plaid_skipped (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES banking.plaid_items(id) ON DELETE CASCADE,
  account_id text NOT NULL UNIQUE, name text NOT NULL, mask text, type text, subtype text, currency text NOT NULL DEFAULT 'USD',
  reason text NOT NULL CHECK (reason IN ('duplicate', 'removed')),
  duplicate_of uuid REFERENCES banking.plaid_accounts(id) ON DELETE SET NULL,
  skip boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS plaid_skipped_item ON banking.plaid_skipped (item_id);
ALTER TABLE banking.plaid_skipped ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON banking.plaid_skipped;
CREATE POLICY tenant_isolation ON banking.plaid_skipped USING (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass()) WITH CHECK (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass());
DROP POLICY IF EXISTS entity_scope ON banking.plaid_skipped;
CREATE POLICY entity_scope ON banking.plaid_skipped AS RESTRICTIVE USING (core.is_bypass() OR EXISTS (SELECT 1 FROM banking.plaid_items i WHERE i.id = plaid_skipped.item_id)) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON banking.plaid_skipped TO aidi_os_app;

-- Hidden subsidiaries (197): their live accounts too.
DROP POLICY IF EXISTS hidden_entity ON banking.plaid_accounts;
CREATE POLICY hidden_entity ON banking.plaid_accounts AS RESTRICTIVE FOR ALL
  USING (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(coalesce(plaid_accounts.entity_id, (SELECT i.entity_id FROM banking.plaid_items i WHERE i.id = plaid_accounts.item_id)))) WITH CHECK (true);

-- Duplicates already in: the same bank, account name, last digits and type in two connections of one workspace. The
-- first connection's account is kept; the later one is skipped. A payment is removed, or moved onto the kept
-- account's company, only when it shares its bank reference (source_ref) with a row that is kept, or its source_ref
-- is the duplicate account's own reference (it came from the connection being removed). Two genuine payments do not
-- share a reference, so both stay on the company they already have.
CREATE TEMP TABLE dup ON COMMIT DROP AS
  WITH a AS (
    SELECT pa.id, pa.item_id, pa.account_id, pa.name, pa.mask, pa.type, pa.subtype, pa.currency, pa.entity_id, i.organization_id AS org, i.institution, i.entity_id AS item_entity, i.created_at AS item_created
      FROM banking.plaid_accounts pa JOIN banking.plaid_items i ON i.id = pa.item_id WHERE i.wm_client_id IS NULL AND nullif(pa.mask, '') IS NOT NULL),
  r AS (SELECT a.*, first_value(a.id) OVER w AS keep_id, row_number() OVER w AS rn FROM a
    WINDOW w AS (PARTITION BY org, lower(coalesce(institution, '')), mask, lower(name), coalesce(type, '') ORDER BY item_created, id))
  SELECT r.*, coalesce(institution, 'Bank') || ' · ' || name || ' ··' || mask AS label FROM r WHERE rn > 1;

INSERT INTO banking.plaid_skipped (organization_id, item_id, account_id, name, mask, type, subtype, currency, reason, duplicate_of)
  SELECT org, item_id, account_id, name, mask, type, subtype, currency, 'duplicate', keep_id FROM dup ON CONFLICT (account_id) DO NOTHING;

DELETE FROM banking.ledger l
 USING dup d
 WHERE l.source = 'bank_feed'
   AND l.organization_id = d.org
   AND l.account_label = d.label
   AND (l.source_ref = d.account_id OR EXISTS (
     SELECT 1 FROM banking.ledger k WHERE k.id <> l.id AND k.organization_id = l.organization_id AND k.source = 'bank_feed' AND k.source_ref = l.source_ref));

UPDATE banking.ledger l SET entity_id = coalesce(k.entity_id, ki.entity_id, l.entity_id)
  FROM dup d JOIN banking.plaid_accounts k ON k.id = d.keep_id JOIN banking.plaid_items ki ON ki.id = k.item_id
 WHERE l.source = 'bank_feed' AND l.organization_id = d.org AND l.account_label = d.label
   AND (l.source_ref = d.account_id OR EXISTS (
     SELECT 1 FROM banking.ledger k2 WHERE k2.id <> l.id AND k2.organization_id = l.organization_id AND k2.source = 'bank_feed' AND k2.source_ref = l.source_ref));

DELETE FROM banking.plaid_accounts WHERE id IN (SELECT id FROM dup);
COMMIT;
