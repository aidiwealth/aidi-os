// Brokerage (investment) connections: institution, owner, and each account's balance as of the last market close.
// ?entity= limits the list to one company (Banking on a company page); ?own=1 leaves out wealth clients' accounts
// (Bank & cash shows only the group's own money). Whether the feature is switched on is included.
export default defineEventHandler(async (event) => {
  await requireRole(event, 'admin', 'gp')
  const on = plaidOn() && (await plaidInvestmentsOn())
  const ent = String(getQuery(event).entity ?? '')
  const links = (await db().query<{ entity_id: string | null }>("SELECT b.id, b.institution, b.status, b.error, b.last_sync, b.positions, b.accounts, b.in_cash, b.entity_id, e.name AS entity, c.name AS client FROM wealth.brokerage_links b LEFT JOIN core.entities e ON e.id = b.entity_id LEFT JOIN wm.clients c ON c.id = b.wm_client_id WHERE ($1 = '' OR b.entity_id::text = $1) AND (NOT $2 OR b.wm_client_id IS NULL OR coalesce(c.house, false)) ORDER BY b.created_at", [/^[0-9a-f-]{36}$/.test(ent) ? ent : '', getQuery(event).own === '1'])).rows
  const scope = String(event.context.entityScope ?? '').split(',').filter(Boolean)
  return { links: scope.length ? links.filter((l) => !l.entity_id || scope.includes(l.entity_id)) : links, plaid: plaidOn(), on, company: (await currentOrg())?.kind === 'company' }
})
