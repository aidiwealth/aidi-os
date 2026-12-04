-- A live account's payments and balances follow that account, not a shared label. A person limited to some
-- companies sees only those companies' live accounts. A hidden company's payments stay out of the group, and a
-- non-admin cannot write a hidden company's statements, forecasts or bank accounts.
BEGIN;
ALTER TABLE banking.ledger ADD COLUMN IF NOT EXISTS plaid_account_id uuid REFERENCES banking.plaid_accounts(id) ON DELETE SET NULL;
ALTER TABLE banking.balances ADD COLUMN IF NOT EXISTS plaid_account_id uuid REFERENCES banking.plaid_accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ledger_plaid_acct ON banking.ledger (plaid_account_id) WHERE plaid_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS balances_plaid_acct ON banking.balances (plaid_account_id) WHERE plaid_account_id IS NOT NULL;

-- Stamp a row only when one live account in the workspace has that label, and no skipped duplicate used it. A shared
-- label is left unset, so the copies are not assigned to the account that was kept.
UPDATE banking.ledger l SET plaid_account_id = x.id
  FROM (
    SELECT pa.organization_id, coalesce(i.institution, 'Bank') || ' · ' || pa.name || coalesce(' ··' || nullif(pa.mask, ''), '') AS label, (array_agg(pa.id ORDER BY pa.id))[1] AS id
      FROM banking.plaid_accounts pa JOIN banking.plaid_items i ON i.id = pa.item_id
     WHERE i.wm_client_id IS NULL
     GROUP BY 1, 2 HAVING count(*) = 1) x
 WHERE l.source = 'bank_feed' AND l.plaid_account_id IS NULL AND l.organization_id = x.organization_id AND l.account_label = x.label
   AND NOT EXISTS (
     SELECT 1 FROM banking.plaid_skipped s JOIN banking.plaid_items si ON si.id = s.item_id
      WHERE s.reason = 'duplicate' AND s.organization_id = x.organization_id
        AND coalesce(si.institution, 'Bank') || ' · ' || s.name || coalesce(' ··' || nullif(s.mask, ''), '') = x.label);
UPDATE banking.balances b SET plaid_account_id = x.id
  FROM (
    SELECT pa.organization_id, coalesce(i.institution, 'Bank') || ' · ' || pa.name || coalesce(' ··' || nullif(pa.mask, ''), '') AS label, (array_agg(pa.id ORDER BY pa.id))[1] AS id
      FROM banking.plaid_accounts pa JOIN banking.plaid_items i ON i.id = pa.item_id
     WHERE i.wm_client_id IS NULL
     GROUP BY 1, 2 HAVING count(*) = 1) x
 WHERE b.source = 'bank_feed' AND b.plaid_account_id IS NULL AND b.organization_id = x.organization_id AND b.account_label = x.label
   AND NOT EXISTS (
     SELECT 1 FROM banking.plaid_skipped s JOIN banking.plaid_items si ON si.id = s.item_id
      WHERE s.reason = 'duplicate' AND s.organization_id = x.organization_id
        AND coalesce(si.institution, 'Bank') || ' · ' || s.name || coalesce(' ··' || nullif(s.mask, ''), '') = x.label);

-- One balance row per live account per day. Rows with no account stay unique on the label, for statements and sheets.
DO $$
DECLARE c text;
BEGIN
  SELECT con.conname INTO c FROM pg_constraint con
   WHERE con.conrelid = 'banking.balances'::regclass AND con.contype = 'u'
     AND pg_get_constraintdef(con.oid) LIKE '%account_label%' AND pg_get_constraintdef(con.oid) LIKE '%as_of%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE banking.balances DROP CONSTRAINT %I', c); END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS balances_label_day ON banking.balances (organization_id, account_label, as_of) WHERE plaid_account_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS balances_plaid_day ON banking.balances (organization_id, plaid_account_id, as_of) WHERE plaid_account_id IS NOT NULL;

-- A feed balance left without an account is a shared label. It is not any one account's cash, and a later per-account
-- row must not sit beside it.
DELETE FROM banking.balances WHERE source = 'bank_feed' AND plaid_account_id IS NULL;

-- The account's own company when it has one. An account with none stays with its connection, and only when that
-- connection is visible. There is no fallback to some other company the caller can see: a hidden connection must
-- not become an in-scope operating company.
DROP POLICY IF EXISTS entity_scope ON banking.plaid_accounts;
CREATE POLICY entity_scope ON banking.plaid_accounts AS RESTRICTIVE
  USING (core.is_bypass()
      OR (plaid_accounts.entity_id IS NOT NULL AND core.entity_in(plaid_accounts.entity_id))
      OR (plaid_accounts.entity_id IS NULL AND EXISTS (
           SELECT 1 FROM banking.plaid_items i WHERE i.id = plaid_accounts.item_id AND core.entity_in(i.entity_id))))
  WITH CHECK (core.is_bypass()
      OR (plaid_accounts.entity_id IS NOT NULL AND core.entity_ok(plaid_accounts.entity_id))
      OR (plaid_accounts.entity_id IS NULL AND EXISTS (
           SELECT 1 FROM banking.plaid_items i WHERE i.id = plaid_accounts.item_id AND core.entity_ok(i.entity_id))));

-- Hidden companies: same read rule as statements, and the same check on writes.
DROP POLICY IF EXISTS hidden_entity ON banking.ledger;
CREATE POLICY hidden_entity ON banking.ledger AS RESTRICTIVE FOR ALL
  USING (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id))
  WITH CHECK (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id));
DROP POLICY IF EXISTS hidden_entity ON banking.balances;
CREATE POLICY hidden_entity ON banking.balances AS RESTRICTIVE FOR ALL
  USING (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id))
  WITH CHECK (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id));
DROP POLICY IF EXISTS hidden_entity ON financials.statements;
CREATE POLICY hidden_entity ON financials.statements AS RESTRICTIVE FOR ALL
  USING (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id))
  WITH CHECK (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id));
DROP POLICY IF EXISTS hidden_entity ON financials.forecasts;
CREATE POLICY hidden_entity ON financials.forecasts AS RESTRICTIVE FOR ALL
  USING (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id))
  WITH CHECK (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id));
DROP POLICY IF EXISTS hidden_entity ON banking.accounts;
CREATE POLICY hidden_entity ON banking.accounts AS RESTRICTIVE FOR ALL
  USING (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id))
  WITH CHECK (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id));
COMMIT;
