-- 216_zero_disconnected_holdings.sql — a brokerage disconnected in Bank & cash or Wealth left its lines in Investments &
-- AUM marked sold but still at their old value, so a disconnected duplicate counted twice. Lines of a connection that
-- no longer exists keep their record at no value. Safe to run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
SELECT h.platform, coalesce(h.meta->>'account', '—') AS account, count(*) AS lines, round(sum(h.current_value)) AS value_set_to_zero
  FROM wealth.holdings h
 WHERE h.import_key LIKE 'plaid:%' AND h.current_value <> 0
   AND (h.status <> 'active' OR NOT EXISTS (SELECT 1 FROM wealth.brokerage_links b WHERE b.id::text = split_part(h.import_key, ':', 2)))
 GROUP BY 1, 2 ORDER BY 1, 2;
UPDATE wealth.holdings h SET status = 'sold', current_value = 0, updated_at = now()
 WHERE h.import_key LIKE 'plaid:%' AND h.current_value <> 0
   AND (h.status <> 'active' OR NOT EXISTS (SELECT 1 FROM wealth.brokerage_links b WHERE b.id::text = split_part(h.import_key, ':', 2)));
-- Also: a bank connection with an account that has no payments at all (it was skipped as a duplicate until the other
-- login was disconnected) reads its whole history again on the next sync. Payments already in are not added twice.
SELECT coalesce(i.institution, 'Bank') AS bank, pa.name AS account_with_no_payments FROM banking.plaid_items i JOIN banking.plaid_accounts pa ON pa.item_id = i.id
 WHERE NOT EXISTS (SELECT 1 FROM banking.ledger l WHERE l.plaid_account_id = pa.id) AND coalesce(pa.type, '') NOT IN ('credit', 'loan', 'investment', 'brokerage');
UPDATE banking.plaid_items i SET tx_cursor = NULL, needs_sync = true
 WHERE i.tx_cursor IS NOT NULL AND EXISTS (SELECT 1 FROM banking.plaid_accounts pa WHERE pa.item_id = i.id AND coalesce(pa.type, '') NOT IN ('credit', 'loan', 'investment', 'brokerage')
   AND NOT EXISTS (SELECT 1 FROM banking.ledger l WHERE l.plaid_account_id = pa.id));
COMMIT;
