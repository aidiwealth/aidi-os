// Group entities with what is tagged to each: deals (as vehicle), portfolio companies (as holder) and documents.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team', 'family')
  const levels = visibleLevels(user.roles)
  const r = await db().query(
    `SELECT e.id, e.name, e.legal_name, e.kind, e.jurisdiction, e.status, e.parent_id, pe.name AS parent_name, e.tax_id, e.registration_number, to_char(e.formation_date, 'YYYY-MM-DD') AS formation_date, e.address,
            (SELECT count(*)::int FROM deals.deals d WHERE d.vehicle_entity_id = e.id AND d.stage NOT IN ('passed')) AS deals,
            (SELECT count(*)::int FROM portfolio.companies c WHERE c.holding_entity_id = e.id AND c.active) AS companies,
            (SELECT count(*)::int FROM core.documents doc WHERE doc.entity_id = e.id AND doc.sensitivity = ANY($1::text[])) AS documents
       FROM core.entities e LEFT JOIN core.entities pe ON pe.id = e.parent_id ORDER BY e.kind, e.name`, [levels])
  // GP2 picks fund vehicles only: funds, SPVs, Aidi Ventures, and any entity already used as a deal vehicle or holder.
  // ?mine=1 (Bank & cash): only the companies GP2 represents (Team → Access → Companies GP2 represents).
  if (event.context.gp2 && getQuery(event).mine) {
    const org = await currentOrg()
    const ids = new Set(Array.isArray(org?.settings.gp2_financial_entities) ? (org!.settings.gp2_financial_entities as string[]) : [])
    return (r.rows as { id: string; name: string; kind: string; deals: number; companies: number }[])
      .filter((e) => ids.has(e.id)).map((e) => ({ id: e.id, name: e.name, kind: e.kind, deals: e.deals, companies: e.companies }))
  }
  if (event.context.gp2) return (r.rows as { id: string; name: string; kind: string; deals: number; companies: number }[])
    .filter((e) => ['fund', 'spv'].includes(e.kind) || /^aidi ventures/i.test(e.name) || e.deals > 0 || e.companies > 0)
    .map((e) => ({ id: e.id, name: e.name, kind: e.kind, deals: e.deals, companies: e.companies }))
  return r.rows
})
