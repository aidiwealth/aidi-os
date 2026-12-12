// Admins: the companies GP2 represents (their Financials, governing documents and Trusts & governance records).
export default defineEventHandler(async (event) => {
  await requireRole(event, 'admin')
  const org = await currentOrg()
  const ids = Array.isArray(org?.settings.gp2_financial_entities) ? (org!.settings.gp2_financial_entities as string[]) : []
  const all = (await db().query<{ id: string; name: string; kind: string }>("SELECT id, name, kind FROM core.entities WHERE status <> 'closed' ORDER BY name")).rows
  return { entities: all, selected: ids.filter((id) => all.some((e) => e.id === id)) }
})
