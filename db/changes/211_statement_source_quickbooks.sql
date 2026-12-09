-- 211_statement_source_quickbooks.sql — figures pulled from QuickBooks are saved as source 'quickbooks' (they were saved
-- as 'manual' and showed as "Entered"), so Financials says where each period came from. Safe to run again.
ALTER TABLE financials.statements DROP CONSTRAINT IF EXISTS statements_source_check;
ALTER TABLE financials.statements ADD CONSTRAINT statements_source_check CHECK (source IN ('manual', 'upload', 'api', 'sheet', 'bank', 'quickbooks'));
