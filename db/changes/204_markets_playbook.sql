-- 204_markets_playbook.sql — Public markets playbook, income ETFs and AI infrastructure lists.
--  markets.rules   the desk's rules as one record per change (limits by risk level, signal thresholds, trade sizing,
--                  the ETF list that fills each account's ETF target, pre-IPO thresholds, themes and house view for
--                  the AI). Never changed or deleted; the latest applies. Each workspace's own (row-level security).
--  New lists in Public markets: Income ETFs (regular distributions, e.g. TOTL) and AI infrastructure (power, cooling,
--  electrical and mechanical contractors, memory and storage, networking, copper, data centres). The AI
--  infrastructure stocks go on the Aidi workspace's watchlist so they are valued, reviewed and can be proposed.
BEGIN;
CREATE TABLE IF NOT EXISTS markets.rules (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid        NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  rules           jsonb       NOT NULL CHECK (jsonb_typeof(rules) = 'object' AND octet_length(rules::text) <= 65536),
  note            text        CHECK (note IS NULL OR length(note) <= 500),
  created_by      uuid        REFERENCES core.users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS markets_rules_org ON markets.rules (organization_id, created_at DESC);
ALTER TABLE markets.rules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON markets.rules;
CREATE POLICY tenant_isolation ON markets.rules USING (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass()) WITH CHECK (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass());
GRANT SELECT, INSERT ON markets.rules TO aidi_os_app;

INSERT INTO markets.instruments (symbol, name, kind, universe)
SELECT s, n, 'etf', ARRAY['etf', 'income'] FROM (VALUES
  ('TOTL','SPDR DoubleLine Total Return Tactical ETF'),('SCHD','Schwab US Dividend Equity ETF'),('VIG','Vanguard Dividend Appreciation ETF'),
  ('VYM','Vanguard High Dividend Yield ETF'),('DGRO','iShares Core Dividend Growth ETF'),('HDV','iShares Core High Dividend ETF'),
  ('NOBL','ProShares S&P 500 Dividend Aristocrats ETF'),('SPYD','SPDR Portfolio S&P 500 High Dividend ETF'),('JEPI','JPMorgan Equity Premium Income ETF'),
  ('JEPQ','JPMorgan Nasdaq Equity Premium Income ETF'),('DIVO','Amplify CWP Enhanced Dividend Income ETF'),('PFF','iShares Preferred and Income Securities ETF'),
  ('LQD','iShares iBoxx $ Investment Grade Corporate Bond ETF'),('VCIT','Vanguard Intermediate-Term Corporate Bond ETF'),('HYG','iShares iBoxx $ High Yield Corporate Bond ETF'),
  ('MUB','iShares National Muni Bond ETF'),('JAAA','Janus Henderson AAA CLO ETF'),('SGOV','iShares 0-3 Month Treasury Bond ETF'),('BIL','SPDR 1-3 Month T-Bill ETF'),
  ('BND','Vanguard Total Bond Market ETF'),('AGG','iShares Core US Aggregate Bond ETF'),('VNQ','Vanguard Real Estate ETF')) AS x(s, n)
ON CONFLICT (symbol) DO UPDATE SET universe = (SELECT array_agg(DISTINCT u) FROM unnest(markets.instruments.universe || EXCLUDED.universe) u);

INSERT INTO markets.instruments (symbol, name, kind, sector, universe)
SELECT s, n, k, sec, ARRAY['ai_infra'] FROM (VALUES
  ('FIX','Comfort Systems USA','stock','Mechanical and electrical contractor'),('EME','EMCOR Group','stock','Mechanical and electrical contractor'),
  ('PWR','Quanta Services','stock','Power grid contractor'),('STRL','Sterling Infrastructure','stock','Site and data-centre construction'),('MTZ','MasTec','stock','Power and communications contractor'),
  ('VRT','Vertiv Holdings','stock','Power and cooling equipment'),('ETN','Eaton','stock','Electrical equipment'),('GEV','GE Vernova','stock','Power generation and grid'),
  ('HUBB','Hubbell','stock','Electrical equipment'),('NVT','nVent Electric','stock','Electrical enclosures and liquid cooling'),('MOD','Modine Manufacturing','stock','Data-centre cooling'),
  ('TT','Trane Technologies','stock','Cooling (HVAC)'),('CARR','Carrier Global','stock','Cooling (HVAC)'),('JCI','Johnson Controls','stock','Building systems and cooling'),
  ('SNDK','Sandisk','stock','Flash memory and storage'),('MU','Micron Technology','stock','Memory (DRAM and HBM)'),('WDC','Western Digital','stock','Hard-drive storage'),('STX','Seagate Technology','stock','Hard-drive storage'),
  ('ANET','Arista Networks','stock','Data-centre networking'),('CLS','Celestica','stock','Servers and networking hardware'),('APH','Amphenol','stock','Connectors and cabling'),
  ('GLW','Corning','stock','Optical fibre'),('COHR','Coherent','stock','Optical networking'),
  ('FCX','Freeport-McMoRan','stock','Copper'),('SCCO','Southern Copper','stock','Copper'),('COPX','Global X Copper Miners ETF','etf','Copper miners'),
  ('CEG','Constellation Energy','stock','Nuclear power'),('VST','Vistra','stock','Power generation'),('TLN','Talen Energy','stock','Power generation'),('CCJ','Cameco','stock','Uranium'),
  ('BE','Bloom Energy','stock','On-site power (fuel cells)'),('EQIX','Equinix','stock','Data-centre REIT'),('DLR','Digital Realty','stock','Data-centre REIT')) AS x(s, n, k, sec)
ON CONFLICT (symbol) DO UPDATE SET universe = (SELECT array_agg(DISTINCT u) FROM unnest(markets.instruments.universe || EXCLUDED.universe) u), sector = coalesce(markets.instruments.sector, EXCLUDED.sector);
UPDATE markets.instruments SET universe = (SELECT array_agg(DISTINCT u) FROM unnest(universe || ARRAY['ai_infra']) u) WHERE symbol IN ('NVDA', 'AVGO', 'AMD', 'NEE') AND NOT ('ai_infra' = ANY(universe));

INSERT INTO markets.watchlist (organization_id, symbol)
SELECT o.id, i.symbol FROM core.organizations o JOIN markets.instruments i ON 'ai_infra' = ANY(i.universe) AND i.kind = 'stock'
 WHERE o.id = (SELECT id FROM core.organizations WHERE plan_code = 'internal' ORDER BY created_at LIMIT 1)
ON CONFLICT DO NOTHING;
COMMIT;
