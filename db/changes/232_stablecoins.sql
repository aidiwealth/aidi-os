-- 232_stablecoins.sql — Aidi stablecoins: BitGo vaults per asset and network, a deposit address per client (renewed
-- after each deposit when set), and each client's allowlist of withdrawal addresses (a new one waits before use).
-- Balances, conversions (Busha) and withdrawals are rows in wm.wallet_txns with currency USDT or USDC. Safe to run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
CREATE TABLE IF NOT EXISTS wm.crypto_vaults (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  asset text NOT NULL CHECK (asset IN ('USDT', 'USDC')), network text NOT NULL CHECK (network ~ '^[a-z0-9_-]{2,20}$'),
  coin text NOT NULL CHECK (length(coin) BETWEEN 2 AND 40), wallet_id text NOT NULL CHECK (length(wallet_id) BETWEEN 8 AND 80),
  wallet_type text NOT NULL DEFAULT 'custody-multisig' CHECK (wallet_type IN ('custody-multisig', 'custody-mpc')),
  decimals int NOT NULL DEFAULT 6 CHECK (decimals BETWEEN 0 AND 18), rotate_each_deposit boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (organization_id, asset, network));
CREATE TABLE IF NOT EXISTS wm.crypto_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES wm.clients(id) ON DELETE CASCADE, vault_id uuid NOT NULL REFERENCES wm.crypto_vaults(id) ON DELETE CASCADE,
  address text NOT NULL UNIQUE CHECK (length(address) BETWEEN 20 AND 120), current boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS crypto_addresses_client ON wm.crypto_addresses (client_id, vault_id) WHERE current;
CREATE TABLE IF NOT EXISTS wm.crypto_allowlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES wm.clients(id) ON DELETE CASCADE, asset text NOT NULL CHECK (asset IN ('USDT', 'USDC')), network text NOT NULL,
  address text NOT NULL CHECK (length(address) BETWEEN 20 AND 120), label text CHECK (label IS NULL OR length(label) <= 80),
  usable_from timestamptz NOT NULL, removed_at timestamptz, created_by uuid REFERENCES core.users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS crypto_allowlist_one ON wm.crypto_allowlist (client_id, network, address) WHERE removed_at IS NULL;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['crypto_vaults', 'crypto_addresses', 'crypto_allowlist'] LOOP
    EXECUTE format('ALTER TABLE wm.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON wm.%I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON wm.%I USING (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass()) WITH CHECK (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON wm.%I TO aidi_os_app', t);
  END LOOP;
END $$;
COMMIT;
