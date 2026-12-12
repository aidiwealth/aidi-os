-- 231_nomba.sql — Nomba (Nigeria) naira account numbers for Aidi wealth clients and Finvry companies, next to Fincra
-- and Monnify. Each account records which provider issued it and its number (incoming payments are matched by number).
-- Safe to run again.
ALTER TABLE wm.virtual_accounts ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'fincra';
ALTER TABLE wm.virtual_accounts ADD COLUMN IF NOT EXISTS account_number text;
CREATE INDEX IF NOT EXISTS wm_virtual_accounts_number ON wm.virtual_accounts (account_number) WHERE account_number IS NOT NULL;
ALTER TABLE wallet.virtual_accounts ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'monnify';
CREATE INDEX IF NOT EXISTS wallet_virtual_accounts_number ON wallet.virtual_accounts (account_number) WHERE account_number IS NOT NULL;
