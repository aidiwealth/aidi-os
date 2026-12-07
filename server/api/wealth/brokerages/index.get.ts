// Brokerage connections for Investments & AUM, with who owns each.
export default defineEventHandler(async (event) => {
  await requireRole(event, 'admin', 'gp')
  const links = (await db().query("SELECT b.id, b.institution, b.status, b.error, b.last_sync, b.positions, e.name AS entity, c.name AS client FROM wealth.brokerage_links b LEFT JOIN core.entities e ON e.id = b.entity_id LEFT JOIN wm.clients c ON c.id = b.wm_client_id ORDER BY b.created_at")).rows
  return { links, plaid: plaidOn() }
})
