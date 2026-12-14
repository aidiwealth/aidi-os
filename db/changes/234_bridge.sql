-- 234_bridge.sql — Bridge (US dollars in and out of USDC) as a wealth provider, next to Alpaca and Busha.
ALTER TABLE wm.provider_accounts DROP CONSTRAINT IF EXISTS provider_accounts_provider_check;
ALTER TABLE wm.provider_accounts ADD CONSTRAINT provider_accounts_provider_check CHECK (provider IN ('alpaca','busha','bridge'));
