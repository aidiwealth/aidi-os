-- Bank feed: exact repair by transaction id, and hidden companies on connections and skipped accounts.
-- Safe whether or not 200_kept_account_feed.sql was run. Does not change payments itself: it marks every live
-- connection for repair, and the app then reads each connection's history again once and ties every payment to its
-- account by the bank's own transaction id (deleting the copies a skipped duplicate brought in, and bringing back any
-- payment of a live account that an earlier clean-up removed). See repairPlaidItem in server/utils/plaid-sync.ts.
BEGIN;
ALTER TABLE banking.plaid_items ADD COLUMN IF NOT EXISTS needs_repair boolean NOT NULL DEFAULT false;
UPDATE banking.plaid_items SET needs_repair = true, needs_sync = true WHERE wm_client_id IS NULL;

-- A connection on a hidden company: admins only, for reading and for writing (a non-admin cannot connect a bank to it).
DROP POLICY IF EXISTS hidden_entity ON banking.plaid_items;
CREATE POLICY hidden_entity ON banking.plaid_items AS RESTRICTIVE FOR ALL
  USING (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id))
  WITH CHECK (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id));

-- A skipped account: hidden from non-admins when its connection's company is hidden, or when the account it duplicates
-- cannot be seen (that account's own rules apply in the subquery).
DROP POLICY IF EXISTS hidden_entity ON banking.plaid_skipped;
CREATE POLICY hidden_entity ON banking.plaid_skipped AS RESTRICTIVE FOR ALL
  USING (core.is_bypass() OR core.see_hidden() OR (
    NOT core.entity_hidden((SELECT i.entity_id FROM banking.plaid_items i WHERE i.id = plaid_skipped.item_id))
    AND (plaid_skipped.duplicate_of IS NULL OR EXISTS (SELECT 1 FROM banking.plaid_accounts k WHERE k.id = plaid_skipped.duplicate_of))))
  WITH CHECK (true);
COMMIT;
