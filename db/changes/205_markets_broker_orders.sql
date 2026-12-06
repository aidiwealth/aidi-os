-- 205_markets_broker_orders.sql — approved trades on Alpaca accounts (execution = 'alpaca') are sent to Alpaca as limit
-- orders; the order's id, status and any error are kept on the proposal, and its fill comes back as a fill to confirm.
BEGIN;
ALTER TABLE markets.proposals ADD COLUMN IF NOT EXISTS broker_order_id text;
ALTER TABLE markets.proposals ADD COLUMN IF NOT EXISTS broker_status   text;
ALTER TABLE markets.proposals ADD COLUMN IF NOT EXISTS broker_error    text CHECK (broker_error IS NULL OR length(broker_error) <= 500);
CREATE INDEX IF NOT EXISTS markets_proposals_broker ON markets.proposals (broker_order_id) WHERE broker_order_id IS NOT NULL;
COMMIT;
