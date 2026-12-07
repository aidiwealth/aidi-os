-- 210_restore_categories.sql — put back in the chart of accounts every company category that bank payments, vendor
-- rules, AI rules, budgets or statement items still use (after Financials was cleared, the payments kept pointing at
-- "cat:<line>:<name>" categories that no longer existed). Each comes back under the same line. Names already in the
-- chart are left as they are. Safe to run again.
BEGIN;
WITH used AS (
  SELECT organization_id, category AS c FROM banking.ledger WHERE category LIKE 'cat:%'
  UNION SELECT organization_id, category FROM banking.category_rules WHERE category LIKE 'cat:%'
  UNION SELECT organization_id, category FROM banking.ai_rules WHERE category LIKE 'cat:%'
  UNION SELECT organization_id, category FROM banking.budgets WHERE category LIKE 'cat:%'
), parsed AS (
  SELECT organization_id, substring(c from '^cat:([a-z_]*):') AS parent,
         left(regexp_replace(btrim(substring(c from '^cat:[a-z_]*:(.*)$')), '\s+', ' ', 'g'), 80) AS name
    FROM used
)
INSERT INTO financials.accounts (organization_id, name, parent)
SELECT DISTINCT ON (organization_id, lower(name)) organization_id, name, coalesce(parent, '')
  FROM parsed p
 WHERE name <> '' AND NOT EXISTS (SELECT 1 FROM financials.accounts a WHERE a.organization_id = p.organization_id AND lower(a.name) = lower(p.name))
 ORDER BY organization_id, lower(name), parent
ON CONFLICT DO NOTHING;
COMMIT;
