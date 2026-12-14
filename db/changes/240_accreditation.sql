-- 240_accreditation.sql — Aidi serves accredited clients: one record per client of how they qualify, what proves it,
-- who checked it and when it must be checked again. Self-certified at sign-up (/aidi); verified by staff.
CREATE TABLE IF NOT EXISTS wm.accreditation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL DEFAULT core.current_org() REFERENCES core.organizations(id) ON DELETE CASCADE,
  client_id uuid NOT NULL UNIQUE REFERENCES wm.clients(id) ON DELETE CASCADE,
  country text NOT NULL CHECK (country IN ('US', 'NG')),
  status text NOT NULL CHECK (status IN ('self_certified', 'not_met', 'verified', 'rejected')),
  method text CHECK (method IS NULL OR method IN ('net_worth', 'income', 'joint_income', 'licence', 'investment_assets', 'professional', 'entity', 'none')),
  house_min_met boolean, answers jsonb NOT NULL DEFAULT '{}', thresholds jsonb NOT NULL DEFAULT '{}',
  attested_at timestamptz, attested_ip text,
  evidence text CHECK (evidence IS NULL OR length(evidence) <= 2000), evidence_doc_id uuid,
  reviewed_by uuid, reviewed_at timestamptz, reverify_on date, note text CHECK (note IS NULL OR length(note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE wm.accreditation ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON wm.accreditation;
CREATE POLICY tenant_isolation ON wm.accreditation USING (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass()) WITH CHECK (organization_id IS NOT DISTINCT FROM core.current_org() OR core.is_bypass());
GRANT SELECT, INSERT, UPDATE, DELETE ON wm.accreditation TO aidi_os_app;
