-- 214_brokerage_in_cash.sql — a brokerage connected through Plaid (e.g. Charles Schwab) can be counted in Bank & cash's
-- "cash and investments today", as an uploaded brokerage account can on Finvry. Off by default. Safe to run again.
ALTER TABLE wealth.brokerage_links ADD COLUMN IF NOT EXISTS in_cash boolean NOT NULL DEFAULT false;
