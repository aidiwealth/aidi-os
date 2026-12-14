-- 241_business_money.sql — Aidi Business money pages: payees (a name and email over a saved bank or address), payments
-- (one-off or repeating, with a second approval above the company's limit), statement settings, and US deposits kept in
-- the ledger so statements and history are complete.
CREATE TABLE IF NOT EXISTS wm.payees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES wm.clients(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120), email text CHECK (email IS NULL OR length(email) <= 200),
  method text NOT NULL CHECK (method IN ('ach', 'wire', 'usdc', 'usdt', 'ngn')),
  allow_id uuid REFERENCES wm.crypto_allowlist(id), ng_bank_id uuid REFERENCES wm.ng_banks(id),
  created_by uuid, created_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz,
  CHECK ((allow_id IS NOT NULL) <> (ng_bank_id IS NOT NULL)));
CREATE INDEX IF NOT EXISTS payees_client ON wm.payees (client_id) WHERE removed_at IS NULL;
CREATE TABLE IF NOT EXISTS wm.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES wm.clients(id) ON DELETE CASCADE, payee_id uuid NOT NULL REFERENCES wm.payees(id),
  amount numeric(20,2) NOT NULL CHECK (amount > 0), asset text NOT NULL CHECK (asset IN ('USD', 'USDC', 'USDT')),
  memo text CHECK (memo IS NULL OR length(memo) <= 140), send_on date NOT NULL DEFAULT current_date,
  repeat text NOT NULL DEFAULT 'none' CHECK (repeat IN ('none', 'weekly', 'biweekly', 'monthly')),
  status text NOT NULL CHECK (status IN ('needs_approval', 'scheduled', 'sent', 'failed', 'declined', 'cancelled')),
  wallet_txn_id uuid REFERENCES wm.wallet_txns(id), series_id uuid, error text,
  created_by uuid, approved_by uuid, approved_at timestamptz, decided_by uuid, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS payments_client ON wm.payments (client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payments_due ON wm.payments (send_on) WHERE status = 'scheduled';
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['payees', 'payments'] LOOP
  EXECUTE format('ALTER TABLE wm.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON wm.%I', t);
  EXECUTE format('CREATE POLICY tenant_isolation ON wm.%I USING (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass()) WITH CHECK (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass())', t);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON wm.%I TO aidi_os_app', t);
END LOOP; END $$;
-- Company settings: payments above this need a second admin (0 = never); where monthly statements are emailed.
ALTER TABLE wm.clients ADD COLUMN IF NOT EXISTS approve_over numeric(20,2) NOT NULL DEFAULT 25000;
ALTER TABLE wm.clients ADD COLUMN IF NOT EXISTS statements_to text CHECK (statements_to IS NULL OR length(statements_to) <= 200);
-- US deposits read from the provider are kept in the ledger once (by the provider's id).
CREATE INDEX IF NOT EXISTS wallet_txns_deposit_ref ON wm.wallet_txns (client_id, source, reference) WHERE kind = 'deposit' AND reference IS NOT NULL;
