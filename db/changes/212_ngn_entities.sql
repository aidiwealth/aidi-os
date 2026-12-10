-- 212_ngn_entities.sql — Aidi Technology Limited and Telroi Limited keep their books in naira, but their figures were
-- saved labelled USD (the Add figures form used the group's currency on Aidi OS). In the Aidi OS organisation only:
-- set both companies' currency to NGN and relabel their saved periods USD -> NGN. The numbers themselves are unchanged
-- (they were typed in naira). Months drafted from a bank are left as they are. Safe to run again.
BEGIN;
CREATE TEMP TABLE ngn_fix ON COMMIT DROP AS
  SELECT e.id, e.name FROM core.entities e
   WHERE e.organization_id = (SELECT id FROM core.organizations WHERE plan_code = 'internal' ORDER BY created_at LIMIT 1)
     AND lower(e.name) IN ('aidi technology limited', 'telroi limited');
SELECT n.name AS company, count(s.id) AS periods_relabelled, min(s.period_end) AS first, max(s.period_end) AS last
  FROM ngn_fix n LEFT JOIN financials.statements s ON s.entity_id = n.id AND s.currency = 'USD' AND s.source <> 'bank'
 GROUP BY n.name ORDER BY n.name;
UPDATE core.entities SET currency = 'NGN' WHERE id IN (SELECT id FROM ngn_fix) AND currency IS DISTINCT FROM 'NGN';
UPDATE financials.statements SET currency = 'NGN', updated_at = now() WHERE entity_id IN (SELECT id FROM ngn_fix) AND currency = 'USD' AND source <> 'bank';
COMMIT;
