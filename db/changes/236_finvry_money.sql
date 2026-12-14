-- 236_finvry_money.sql — Finvry money account and treasury.
-- A Finvry company that opens a money account becomes a business client of Aidi Wealth (in Aidi's own workspace),
-- linked back to its Finvry workspace; its balances, coins and conversions use the same rails as wealth clients.
ALTER TABLE wm.clients ADD COLUMN IF NOT EXISTS finvry_org_id uuid REFERENCES core.organizations(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS clients_finvry_org ON wm.clients (finvry_org_id) WHERE finvry_org_id IS NOT NULL;
-- Treasury: a fixed-rate plan holds a principal for a term; the money comes from (and goes back to) the balance.
ALTER TABLE wm.savings_plans ADD COLUMN IF NOT EXISTS principal numeric(16,2);
ALTER TABLE wm.savings_plans ADD COLUMN IF NOT EXISTS term_months integer CHECK (term_months IS NULL OR term_months BETWEEN 1 AND 60);
ALTER TABLE wm.savings_plans ADD COLUMN IF NOT EXISTS funded_from text;
ALTER TABLE wm.savings_plans ADD COLUMN IF NOT EXISTS early_rule text CHECK (early_rule IS NULL OR early_rule IN ('earned','none'));
ALTER TABLE wm.savings_plans ADD COLUMN IF NOT EXISTS closed_at timestamptz;
ALTER TABLE wm.savings_plans ADD COLUMN IF NOT EXISTS paid_out numeric(16,2);
ALTER TABLE wm.savings_plans ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
