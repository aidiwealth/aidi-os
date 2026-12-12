// Addresses campaigns skip (unsubscribed, bounced, complained, or added by an admin).
export default defineEventHandler(async (event) => {
  await requireCampaigns(event)
  return { rows: (await db().query('SELECT email, reason, created_at FROM financials.email_suppressions ORDER BY created_at DESC LIMIT 2000')).rows }
})
