// One campaign's recipients and what happened to each email.
export default defineEventHandler(async (event) => {
  await requireCampaigns(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/.test(id)) throw apiError('not_found', 'Not found', 404)
  return { sends: (await db().query(`SELECT coalesce(s.email, i.email) AS email, coalesce(s.name, i.name) AS name, s.sent_at, s.delivery, s.first_opened_at, s.clicks, s.unsubscribed_at
      FROM financials.update_sends s LEFT JOIN financials.investors i ON i.id = s.investor_id WHERE s.update_id = $1 ORDER BY s.sent_at DESC LIMIT 5000`, [id])).rows }
})
