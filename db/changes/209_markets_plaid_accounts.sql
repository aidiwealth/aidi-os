-- 209_markets_plaid_accounts.sql — a Public markets account can take its holdings and cash from a brokerage account
-- connected through Plaid (US). The Plaid accounts of each connection are kept on the connection to choose from.
BEGIN;
ALTER TABLE wealth.brokerage_links ADD COLUMN IF NOT EXISTS accounts jsonb NOT NULL DEFAULT '[]';
ALTER TABLE markets.accounts ADD COLUMN IF NOT EXISTS plaid_link_id uuid REFERENCES wealth.brokerage_links(id) ON DELETE SET NULL;
ALTER TABLE markets.accounts ADD COLUMN IF NOT EXISTS plaid_account_id text;
CREATE UNIQUE INDEX IF NOT EXISTS markets_accounts_plaid ON markets.accounts (plaid_link_id, plaid_account_id) WHERE plaid_link_id IS NOT NULL AND status = 'active';
COMMIT;
