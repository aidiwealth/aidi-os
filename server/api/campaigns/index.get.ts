// Campaigns: each with its delivery numbers, plus the workspace's sending health.
export default defineEventHandler(async (event) => {
  await requireCampaigns(event)
  const rows = (await db().query(`SELECT u.id, u.title, u.status, u.send_state, u.created_at, u.updated_at, u.sent_at, u.sent_to,
      count(s.id)::int AS sent, count(s.id) FILTER (WHERE s.delivery = 'delivered')::int AS delivered, count(s.id) FILTER (WHERE s.first_opened_at IS NOT NULL)::int AS opened,
      count(s.id) FILTER (WHERE s.clicks > 0)::int AS clicked, count(s.id) FILTER (WHERE s.delivery = 'bounced')::int AS bounced, count(s.id) FILTER (WHERE s.delivery = 'complained')::int AS complained,
      count(s.id) FILTER (WHERE s.delivery = 'failed')::int AS failed, count(s.id) FILTER (WHERE s.unsubscribed_at IS NOT NULL)::int AS unsubscribed
      FROM financials.updates u LEFT JOIN financials.update_sends s ON s.update_id = u.id WHERE u.kind = 'campaign' GROUP BY u.id ORDER BY coalesce(u.sent_at, u.created_at) DESC`)).rows
  return { campaigns: rows, health: await sendHealth() }
})
