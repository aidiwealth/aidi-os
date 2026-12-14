-- US dollar payouts for Nigerian clients and companies (server/utils/ng-usd.ts): which provider pays their US banks
-- when an admin moves them off the default (Bridge, or Juicyway as backup).
ALTER TABLE wm.clients ADD COLUMN IF NOT EXISTS usd_payout_provider text;
ALTER TABLE wm.clients DROP CONSTRAINT IF EXISTS clients_usd_payout_provider_check;
ALTER TABLE wm.clients ADD CONSTRAINT clients_usd_payout_provider_check CHECK (usd_payout_provider IS NULL OR usd_payout_provider IN ('bridge', 'juicyway'));
