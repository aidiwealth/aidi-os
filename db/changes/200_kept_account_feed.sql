-- Apply once, by hand, after 199_ledger_account_scope.sql:
--   psql "$ADMIN_DATABASE_URL" -f db/changes/200_kept_account_feed.sql
-- 198 and 199 are already applied. Leave them as they were. Do not run them again.
--
-- 198 removed the later live account and tried to drop its copy of each payment when source_ref equalled that
-- account's id, or equalled another feed row's source_ref. A feed payment is stored under the bank's transaction id.
-- That id is unique, and it is not the account id, so neither match hit and the second copy stayed in the ledger.
-- Where the kept account is now the only live account for that label, keep the payments it already had and drop the
-- second feed row the removed connection brought in.
--
-- 199 stamped a label only when no skipped duplicate had used it, so the kept account's payments and balances stayed
-- unstamped. Its payments then dropped off the statement. Stamp them even when a skipped duplicate shares the label.
-- Delete an unstamped feed balance only after that account's own balance for the same day is stored. A balance 199
-- already removed is not invented here; the next refresh writes that account's own row from the payments kept below.
BEGIN;

-- One live account for the label (the one 198 kept). The label is the text the feed stores, cut to 160.
CREATE TEMP TABLE one_live ON COMMIT DROP AS
  SELECT org, label, (array_agg(id ORDER BY item_created, id))[1] AS keep_id,
         (array_agg(coalesce(acct_entity, item_entity) ORDER BY item_created, id))[1] AS keep_entity
    FROM (
      SELECT pa.organization_id AS org, pa.id, pa.entity_id AS acct_entity, i.entity_id AS item_entity, i.created_at AS item_created,
             left(coalesce(i.institution, 'Bank') || ' · ' || pa.name || coalesce(' ··' || nullif(pa.mask, ''), ''), 160) AS label
        FROM banking.plaid_accounts pa
        JOIN banking.plaid_items i ON i.id = pa.item_id
       WHERE i.wm_client_id IS NULL) a
   GROUP BY org, label
  HAVING count(*) = 1;

-- The connection that was removed: a skipped duplicate of that kept account, and the company it was connected from
-- when that company is not the kept account's.
CREATE TEMP TABLE removed ON COMMIT DROP AS
  SELECT o.org, o.label, o.keep_id, o.keep_entity, min(si.created_at) AS dup_created, count(DISTINCT s.id)::int AS n_dup,
         coalesce(array_agg(DISTINCT si.entity_id) FILTER (WHERE si.entity_id IS NOT NULL AND si.entity_id IS DISTINCT FROM o.keep_entity), ARRAY[]::uuid[]) AS dup_entities
    FROM one_live o
    JOIN banking.plaid_skipped s ON s.organization_id = o.org AND s.reason = 'duplicate'
    JOIN banking.plaid_items si ON si.id = s.item_id
   WHERE s.duplicate_of = o.keep_id
      OR (s.duplicate_of IS NULL
          AND left(coalesce(si.institution, 'Bank') || ' · ' || s.name || coalesce(' ··' || nullif(s.mask, ''), ''), 160) = o.label)
   GROUP BY o.org, o.label, o.keep_id, o.keep_entity;

-- A second copy of a payment the kept account already has. When the removed connection was for another company, the
-- copy is the row stored under that company. When it was the same company, the copy is a later row from the fortnight
-- that connection was added, and only as many as that connection brought in. Two payments stored in the same import
-- stay. A payment only the removed connection brought in, with no twin already on the kept account, stays.
DELETE FROM banking.ledger AS l
 USING (
   SELECT DISTINCT g.id
     FROM (
       SELECT l.id, l.created_at, l.entity_id, r.dup_created, r.n_dup, r.dup_entities,
              count(*) FILTER (WHERE l.created_at < r.dup_created) OVER w AS n_before,
              row_number() OVER w AS rn,
              bool_or(NOT (l.entity_id = ANY(r.dup_entities))) OVER (PARTITION BY l.organization_id, l.account_label, l.txn_date, l.amount, l.direction, l.description, l.currency) AS kept_side
         FROM banking.ledger l
         JOIN removed r ON r.org = l.organization_id AND r.label = l.account_label
        WHERE l.source = 'bank_feed'
       WINDOW w AS (PARTITION BY l.organization_id, l.account_label, l.txn_date, l.amount, l.direction, l.description, l.currency
                    ORDER BY l.created_at, l.id)
     ) g
    WHERE (cardinality(g.dup_entities) > 0 AND g.entity_id = ANY(g.dup_entities) AND g.kept_side)
       OR (cardinality(g.dup_entities) = 0
           AND g.n_before > 0
           AND g.created_at >= g.dup_created
           AND g.created_at < g.dup_created + interval '14 days'
           AND g.rn > g.n_before
           AND g.rn <= g.n_before * (1 + g.n_dup))
 ) d
 WHERE l.id = d.id;

-- Stamp the rows that remain, including when a skipped duplicate shares the label. A label that still has two
-- live accounts is left unset.
UPDATE banking.ledger l SET plaid_account_id = o.keep_id
  FROM one_live o
 WHERE l.source = 'bank_feed' AND l.plaid_account_id IS NULL
   AND l.organization_id = o.org AND l.account_label = o.label;

-- Same for balances, unless that account already has its own row for the day.
UPDATE banking.balances b SET plaid_account_id = o.keep_id
  FROM one_live o
 WHERE b.source = 'bank_feed' AND b.plaid_account_id IS NULL
   AND b.organization_id = o.org AND b.account_label = o.label
   AND NOT EXISTS (
     SELECT 1 FROM banking.balances k
      WHERE k.organization_id = b.organization_id AND k.plaid_account_id = o.keep_id AND k.as_of = b.as_of AND k.id <> b.id);

-- The unstamped row goes only once the account's own row for that day is stored. A day that has no owned row keeps
-- the unstamped balance: it is still the only figure for that label.
DELETE FROM banking.balances b
 USING one_live o
 WHERE b.source = 'bank_feed' AND b.plaid_account_id IS NULL
   AND b.organization_id = o.org AND b.account_label = o.label
   AND EXISTS (
     SELECT 1 FROM banking.balances k
      WHERE k.organization_id = b.organization_id AND k.plaid_account_id = o.keep_id AND k.as_of = b.as_of);

-- Live accounts: the same hidden write check the ledger has. A non-admin cannot write an account onto a hidden company.
DROP POLICY IF EXISTS hidden_entity ON banking.plaid_accounts;
CREATE POLICY hidden_entity ON banking.plaid_accounts AS RESTRICTIVE FOR ALL
  USING (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(coalesce(plaid_accounts.entity_id, (SELECT i.entity_id FROM banking.plaid_items i WHERE i.id = plaid_accounts.item_id))))
  WITH CHECK (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(coalesce(plaid_accounts.entity_id, (SELECT i.entity_id FROM banking.plaid_items i WHERE i.id = plaid_accounts.item_id))));
COMMIT;
