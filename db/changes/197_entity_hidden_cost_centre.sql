-- Subsidiaries: hide one, or treat it as a cost centre in the group.
--  hidden: only admins see it (its figures, forecasts, customers and bank accounts). Everyone else, including investors,
--   board and investor links, viewers and the team, gets nothing from it. Its numbers are never added into the group,
--   for anyone. The app sends app.see_hidden = 'on' for admins only.
--  group_role 'cost_centre': a pass-through company (e.g. one that holds a platform and is funded by the parent). It
--   is added into the group, but its months never create a group month or hold one back.
BEGIN;
ALTER TABLE core.entities ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false;
ALTER TABLE core.entities ADD COLUMN IF NOT EXISTS group_role text NOT NULL DEFAULT 'operating';
ALTER TABLE core.entities DROP CONSTRAINT IF EXISTS entities_group_role_check;
ALTER TABLE core.entities ADD CONSTRAINT entities_group_role_check CHECK (group_role IN ('operating', 'cost_centre'));

CREATE OR REPLACE FUNCTION core.see_hidden() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT coalesce(current_setting('app.see_hidden', true), '') = 'on' $$;
CREATE OR REPLACE FUNCTION core.entity_hidden(eid uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT eid IS NOT NULL AND EXISTS (SELECT 1 FROM core.entities e WHERE e.id = eid AND e.hidden) $$;
GRANT EXECUTE ON FUNCTION core.see_hidden() TO aidi_os_app;
GRANT EXECUTE ON FUNCTION core.entity_hidden(uuid) TO aidi_os_app;

-- Figures, forecasts and bank accounts (and through them bank statements, transactions and imports) of a hidden
-- company: admins only.
DROP POLICY IF EXISTS hidden_entity ON financials.statements;
CREATE POLICY hidden_entity ON financials.statements AS RESTRICTIVE FOR ALL USING (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id)) WITH CHECK (true);
DROP POLICY IF EXISTS hidden_entity ON financials.forecasts;
CREATE POLICY hidden_entity ON financials.forecasts AS RESTRICTIVE FOR ALL USING (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id)) WITH CHECK (true);
DROP POLICY IF EXISTS hidden_entity ON banking.accounts;
CREATE POLICY hidden_entity ON banking.accounts AS RESTRICTIVE FOR ALL USING (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id)) WITH CHECK (true);
DROP POLICY IF EXISTS hidden_entity ON banking.statements;
CREATE POLICY hidden_entity ON banking.statements AS RESTRICTIVE FOR ALL USING (core.is_bypass() OR statements.account_id IS NULL OR EXISTS (SELECT 1 FROM banking.accounts a WHERE a.id = statements.account_id)) WITH CHECK (true);

-- Customer revenue: the group (no company named) never includes a hidden company, even for admins; the company
-- itself, by name, only for admins.
DO $m$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['financials.customers', 'financials.customer_revenue', 'financials.customer_config', 'financials.customer_imports'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS cust_entity ON %s', t);
    EXECUTE format($p$CREATE POLICY cust_entity ON %s AS RESTRICTIVE
      USING ((core.cust_entity() IS NULL AND (core.is_bypass() OR NOT core.entity_hidden(entity_id)))
          OR (entity_id = core.cust_entity() AND (core.is_bypass() OR core.see_hidden() OR NOT core.entity_hidden(entity_id))))
      WITH CHECK (core.cust_entity() IS NULL OR entity_id = core.cust_entity())$p$, t);
  END LOOP;
END $m$;
COMMIT;
