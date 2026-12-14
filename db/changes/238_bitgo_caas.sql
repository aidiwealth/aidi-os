-- 238_bitgo_caas.sql — BitGo Crypto-as-a-Service (US customers' own BitGo accounts), and ledger statuses for money
-- that is moving: 'pending' (sent to a provider, not yet settled) and 'processing'. Safe to run again.
ALTER TABLE wm.wallet_txns DROP CONSTRAINT IF EXISTS wallet_txns_status_check;
ALTER TABLE wm.wallet_txns ADD CONSTRAINT wallet_txns_status_check CHECK (status IN ('requested','pending','processing','confirmed','rejected'));
-- Amounts in USDC keep cents; the ledger is a record, the provider's balance is the source of truth.
ALTER TABLE wm.provider_accounts DROP CONSTRAINT IF EXISTS provider_accounts_provider_check;
ALTER TABLE wm.provider_accounts ADD CONSTRAINT provider_accounts_provider_check CHECK (provider IN ('alpaca','busha','bridge','bitgo_caas'));
-- Saved banks for dollars out sit beside saved addresses (asset USD, network 'bank' at BitGo or 'ach' at Bridge).
ALTER TABLE wm.crypto_allowlist DROP CONSTRAINT IF EXISTS crypto_allowlist_asset_check;
ALTER TABLE wm.crypto_allowlist ADD CONSTRAINT crypto_allowlist_asset_check CHECK (asset IN ('USDT','USDC','USD'));
