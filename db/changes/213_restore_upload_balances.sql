-- 213_restore_upload_balances.sql — statements uploaded on Aidi OS Bank & cash lost their balances (a clean-up for the
-- older statement accounts removed them on every page load; fixed in server/utils/statement-ledger.ts). Each uploaded
-- statement's closing balance is put back at its period end. Balances already there are kept. Safe to run again.
INSERT INTO banking.balances (organization_id, entity_id, account_label, as_of, balance, currency, source)
SELECT DISTINCT ON (u.organization_id, u.account_label, u.period_end) u.organization_id, u.entity_id, u.account_label, u.period_end, u.closing, u.currency, 'statement'
  FROM banking.uploads u
 WHERE u.closing IS NOT NULL AND u.period_end IS NOT NULL
 ORDER BY u.organization_id, u.account_label, u.period_end, u.created_at DESC
ON CONFLICT DO NOTHING;
SELECT u.account_label AS account, to_char(max(u.period_end), 'YYYY-MM-DD') AS latest_statement, (array_agg(u.closing ORDER BY u.period_end DESC))[1] AS closing
  FROM banking.uploads u WHERE u.organization_id = (SELECT id FROM core.organizations WHERE plan_code = 'internal' ORDER BY created_at LIMIT 1)
 GROUP BY u.account_label ORDER BY 1;
