// A Finvry company workspace's own record (created with the workspace) and helpers for its dashboard and investor page.
export async function companyEntityId(): Promise<string | null> {
  const r = await db().query<{ id: string }>("SELECT id FROM core.entities WHERE kind = 'operating' ORDER BY (parent_id IS NOT NULL), created_at LIMIT 1")
  return r.rows[0]?.id ?? null
}
// Where a bank account, payment or statement with no company of its own belongs. On Aidi OS that is the family office
// (the company the family's own wealth account is linked to, e.g. The Gbolade Family), not the first operating company;
// on a Finvry workspace it is the workspace's company.
export async function bankHomeEntityId(): Promise<string | null> {
  const fo = (await db().query<{ id: string }>('SELECT c.entity_id AS id FROM wm.clients c JOIN core.entities e ON e.id = c.entity_id WHERE c.house ORDER BY c.created_at LIMIT 1').catch(() => ({ rows: [] as { id: string }[] }))).rows[0]?.id
  return fo ?? companyEntityId()
}
export const METRIC_LABEL: Record<string, string> = { revenue: 'Revenue', gross_profit: 'Gross profit', gross_margin: 'Gross margin', opex_total: 'Operating costs', ebitda: 'EBITDA', net_income: 'Net income', cash: 'Cash', burn: 'Monthly burn', runway: 'Runway', total_assets: 'Total assets', equity: 'Equity' }
