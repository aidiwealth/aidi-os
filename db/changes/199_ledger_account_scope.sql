-- A live account's payments and balances follow that account, not a shared label. A person limited to some
-- companies sees only those companies' live accounts. A hidden company's payments stay out of the group, and a
-- non-admin cannot write a hidden company's statements, forecasts or bank accounts.
BEGIN;
ALTER TABLE banking.ledger ADD COLUMN IF NOT EXISTS plaid_account_id uuid REFERENCES banking.plaid_accounts(id) ON DELETE SET NULL;
ALTER TABLE banking.balances ADD COLUMN IF NOT EXISTS plaid_account_id uuid REFERENCES banking.plaid_accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ledger_plaid_acct ON banking.ledger (plaid_account_id) WHERE plaid_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS balances_plaid_acct ON banking.balances (plaid_account_id) WHERE plaid_account_id IS NOT NULL;

-- Stamp a row only when one live account in the workspace has that label. A shared label is left unset, so a later
-- move or removal cannot rewrite the other account.
UPDATE banking.ledger l SET plaid_account_id = x.id
  FROM (
    SELECT pa.organization_id, coalesce(i.institution, 'Bank') || ' · ' || pa.name || coalesce(' ··' || nullif(pa.mask, ''), '') AS label, (array_agg(pa.id ORDER BY pa.id))[1] AS id
      FROM banking.plaid_accounts pa JOIN banking.plaid_items i ON i.id = pa.item_id
     WHERE i.wm_client_id IS NULL
     GROUP BY 1, 2 HAVING count(*) = 1) x
 WHERE l.source = 'bank_feed' AND l.plaid_account_id IS NULL AND l.organization_id = x.organization_id AND l.account_label = x.label;
UPDATE banking.balances b SET plaid_account_id = x.id
  FROM (
    SELECT pa.organization_id, coalesce(i.institution, 'Bank') || ' · ' || pa.name || coalesce(' ··' || nullif(pa.mask, ''), '') AS label, (array_agg(pa.id ORDER BY pa.id))[1] AS id
      FROM banking.plaid_accounts pa JOIN banking.plaid_items i ON i.id = pa.item_id
     WHERE i.wm_client_id IS NULL
     GROUP BY 1, 2 HAVING count(*) = 1) x
 WHERE b.source = 'bank_feed' AND b.plaid_account_id IS NULL AND b.organization_id = x.organization_id AND b.account_label = x.label;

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
