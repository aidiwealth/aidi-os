-- 217_remove_disconnected_holdings.sql — lines in Investments & AUM left behind by a brokerage connection that was
-- disconnected (they showed as "… · sold" at $0) are removed. Positions sold at a brokerage that is still connected,
-- and anything entered by hand, are kept. Safe to run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
SELECT h.platform, coalesce(h.meta->>'account', '—') AS account, count(*) AS lines_removed
  FROM wealth.holdings h
 WHERE h.import_key LIKE 'plaid:%' AND NOT EXISTS (SELECT 1 FROM wealth.brokerage_links b WHERE b.id::text = split_part(h.import_key, ':', 2))
 GROUP BY 1, 2 ORDER BY 1, 2;
DELETE FROM wealth.holdings h
 WHERE h.import_key LIKE 'plaid:%' AND NOT EXISTS (SELECT 1 FROM wealth.brokerage_links b WHERE b.id::text = split_part(h.import_key, ':', 2));
COMMIT;
