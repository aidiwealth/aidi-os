// The people in one campaign list.
export default defineEventHandler(async (event) => {
  await requireCampaigns(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/.test(id)) throw apiError('not_found', 'Not found', 404)
  const l = (await db().query<{ id: string; name: string }>("SELECT id, name FROM crm.lists WHERE id = $1 AND kind = 'marketing'", [id])).rows[0]
  if (!l) throw apiError('not_found', 'Not found', 404)
  const off = await suppressed()
  const rows = (await db().query<{ id: string; name: string; email: string; subscribed: boolean; marketing_only: boolean }>('SELECT c.id, c.name, c.email, c.subscribed, c.marketing_only FROM crm.list_members m JOIN crm.contacts c ON c.id = m.contact_id WHERE m.list_id = $1 ORDER BY c.name LIMIT 20000', [id])).rows
  return { list: l, people: rows.map((r) => ({ ...r, blocked: off.has(r.email.toLowerCase()) })) }
})
