// Campaign lists (separate from LP & partner contact lists), with subscribed counts.
export default defineEventHandler(async (event) => {
  await requireCampaigns(event)
  return { lists: (await db().query(`SELECT l.id, l.name, l.created_at, count(c.id)::int AS n, count(c.id) FILTER (WHERE c.subscribed)::int AS subscribed
      FROM crm.lists l LEFT JOIN crm.list_members m ON m.list_id = l.id LEFT JOIN crm.contacts c ON c.id = m.contact_id WHERE l.kind = 'marketing' GROUP BY l.id ORDER BY l.name`)).rows }
})
