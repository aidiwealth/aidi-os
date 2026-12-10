-- 218_dedupe_live_accounts.sql — the same bank account counted on two connections of the same bank (e.g. one Citi
-- login connected twice) is counted once. The copy kept is the one assigned to a company (else on a connection with a
-- company, else the newer connection); the other copy is set aside as a duplicate (it stays set aside on later syncs)
-- and its payments and balances are removed — the kept copy's connection reads the account's history again. Safe to
-- run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
CREATE TEMP TABLE d ON COMMIT DROP AS
WITH acc AS (
  SELECT pa.id, pa.organization_id AS org, pa.item_id, pa.account_id, pa.name, pa.mask, pa.type, pa.subtype, pa.currency, coalesce(pa.entity_id, i.entity_id) AS ent,
         lower(coalesce(i.institution, '')) AS inst, i.created_at AS item_at, pa.entity_id IS NOT NULL AS own_co, i.entity_id IS NOT NULL AS item_co
    FROM banking.plaid_accounts pa JOIN banking.plaid_items i ON i.id = pa.item_id
   WHERE i.wm_client_id IS NULL AND pa.mask IS NOT NULL),
ranked AS (
  SELECT acc.*, row_number() OVER (PARTITION BY org, inst, mask, lower(name), coalesce(type, '') ORDER BY own_co DESC, item_co DESC, item_at DESC) AS rn,
         first_value(id) OVER (PARTITION BY org, inst, mask, lower(name), coalesce(type, '') ORDER BY own_co DESC, item_co DESC, item_at DESC) AS keep_id,
         first_value(item_id) OVER (PARTITION BY org, inst, mask, lower(name), coalesce(type, '') ORDER BY own_co DESC, item_co DESC, item_at DESC) AS keep_item
    FROM acc)
SELECT * FROM ranked WHERE rn > 1;

SELECT initcap(d.inst) AS bank, d.name || ' ··' || d.mask AS account, coalesce(e.name, '— no company') AS duplicate_was_under, coalesce(k.name, '— no company') AS kept_under
  FROM d LEFT JOIN core.entities e ON e.id = d.ent
  LEFT JOIN banking.plaid_accounts kp ON kp.id = d.keep_id LEFT JOIN banking.plaid_items ki ON ki.id = kp.item_id LEFT JOIN core.entities k ON k.id = coalesce(kp.entity_id, ki.entity_id);

-- The kept copy takes the company if only the duplicate had one.
UPDATE banking.plaid_accounts kp SET entity_id = d.ent FROM d WHERE kp.id = d.keep_id AND d.ent IS NOT NULL
   AND kp.entity_id IS NULL AND NOT EXISTS (SELECT 1 FROM banking.plaid_items ki WHERE ki.id = kp.item_id AND ki.entity_id IS NOT NULL);
INSERT INTO banking.plaid_skipped (organization_id, item_id, account_id, name, mask, type, subtype, currency, reason, duplicate_of)
  SELECT d.org, d.item_id, d.account_id, d.name, d.mask, d.type, d.subtype, d.currency, 'duplicate', d.keep_id FROM d
  ON CONFLICT (account_id) DO UPDATE SET skip = true, reason = 'duplicate', duplicate_of = EXCLUDED.duplicate_of;
DELETE FROM banking.ledger l USING d WHERE l.source = 'bank_feed' AND l.plaid_account_id = d.id;
DELETE FROM banking.balances b USING d WHERE b.source = 'bank_feed' AND b.plaid_account_id = d.id;
UPDATE banking.accounts a SET active = false, plaid_account_id = NULL FROM d
 WHERE a.plaid_account_id = d.id AND EXISTS (SELECT 1 FROM banking.accounts k WHERE k.plaid_account_id = d.keep_id);
UPDATE banking.accounts a SET plaid_account_id = d.keep_id FROM d WHERE a.plaid_account_id = d.id;
DELETE FROM banking.plaid_accounts pa USING d WHERE pa.id = d.id;
UPDATE banking.plaid_items i SET tx_cursor = NULL, needs_sync = true FROM d WHERE i.id = d.keep_item;

-- Every live bank account and the company it now counts under.
SELECT coalesce(i.institution, 'Bank') AS bank, pa.name || coalesce(' ··' || pa.mask, '') AS account, coalesce(e.name, '— no company (family office)') AS company, pa.current AS balance
  FROM banking.plaid_accounts pa JOIN banking.plaid_items i ON i.id = pa.item_id LEFT JOIN core.entities e ON e.id = coalesce(pa.entity_id, i.entity_id)
 WHERE i.wm_client_id IS NULL ORDER BY 3, 1, 2;
COMMIT;
