// What figures can be recorded for: entities and funds, and companies (portfolio and group companies).
export default defineEventHandler(async (event) => {
  await requireRole(event, 'gp', 'team', 'family')
  // Funds and SPVs are listed only once they have figures here (a fund like the Angel Fund is not an operating company
  // with its own accounts); companies and entities always are.
  // Hidden subsidiaries: admins only (seesHidden), and marked.
  const see = seesHidden()
  const e = await db().query("SELECT e.id, e.name, e.kind, e.hidden, e.currency FROM core.entities e WHERE e.status <> 'closed' AND ($1 OR NOT e.hidden) AND (e.kind NOT IN ('fund','spv') OR EXISTS (SELECT 1 FROM financials.statements s WHERE s.entity_id = e.id)) ORDER BY (e.kind IN ('fund','spv')) DESC, e.name", [see])
  const c = await db().query("SELECT id, name, relationship FROM portfolio.companies ORDER BY (relationship = 'subsidiary') DESC, name")
  const cur = await db().query<{ currency: string }>('SELECT DISTINCT currency FROM financials.statements ORDER BY 1')
  const org = (await currentOrg())!
  const rep = org.settings.reporting_currency as string | undefined
  const company = org.kind === 'company' ? { subject: 'entity:' + (await companyEntityId()), name: org.name, currency: (org.settings.currency as string) || 'USD', reporting: rep || null, rate_as_of: rep ? (await fxRates()).asOf : null, structure: (org.settings.structure as 'single' | 'group' | undefined) ?? null, group_name: '' } : null
  // A company's own Financials pages: the company first, then its subsidiaries (each with its name and currency).
  // Subsidiaries only on the Scale plan: on another plan just the company (subsidiaries kept, counted as hidden).
  const all = org.kind === 'company' ? (await db().query<{ id: string; name: string; currency: string | null; main: boolean; hidden: boolean; group_role: string }>("SELECT id, name, currency, parent_id IS NULL AS main, hidden, group_role FROM core.entities WHERE kind = 'operating' AND status <> 'closed' AND ($1 OR NOT hidden) ORDER BY (parent_id IS NOT NULL), created_at", [see])).rows : []
  const subsOk = await subsidiariesAllowed()
  const pages = subsOk ? all : all.filter((p) => p.main)
  if (company && pages[0]?.main) company.name = pages[0].name
  // The group's currency: the reporting currency set for the organisation, else its own, else USD (Aidi OS: USD). Listed
  // first, so a company saving in NGN never turns the group view into naira.
  const reporting = /^[A-Z]{3}$/.test(String(rep ?? '')) ? rep! : /^[A-Z]{3}$/.test(String(org.settings.currency ?? '')) ? String(org.settings.currency) : 'USD'
  if (company) company.group_name = String(org.settings.group_name ?? '').trim() || company.name + ' group'
  return { company, pages, subs_hidden: all.length - pages.length, paid: org.kind === 'company' && org.plan_code === 'company_scale', entities: e.rows, companies: c.rows, currencies: [...new Set([reporting, ...cur.rows.map((r) => r.currency)])], reporting, lines: LINES, derived: DERIVED }
})
