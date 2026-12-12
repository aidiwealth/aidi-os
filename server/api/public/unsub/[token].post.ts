// One-click unsubscribe from a workspace's investor updates or campaigns (also the mail app's List-Unsubscribe).
export default defineEventHandler(async (event) => {
  const token = String(getRouterParam(event, 'token') ?? '')
  if (token.length < 30) throw apiError('invalid_link', 'This link is not valid.', 404)
  const s = (await asPlatform(() => db().query<{ id: string; organization_id: string; update_id: string; email: string; company: string; kind: string }>(
    `SELECT s.id, s.organization_id, s.update_id, lower(coalesce(s.email, i.email)) AS email, coalesce(nullif(o.settings->>'public_name', ''), o.name) AS company, u.kind
       FROM financials.update_sends s LEFT JOIN financials.investors i ON i.id = s.investor_id JOIN financials.updates u ON u.id = s.update_id JOIN core.organizations o ON o.id = s.organization_id WHERE s.token_hash = $1`, [sha256(token)]))).rows[0]
  if (!s?.email) throw apiError('invalid_link', 'This link is not valid.', 404)
  await asPlatform(async () => {
    await db().query('UPDATE crm.contacts SET subscribed = false WHERE organization_id = $1 AND lower(email) = $2', [s.organization_id, s.email])
    await db().query('UPDATE financials.update_sends SET unsubscribed_at = coalesce(unsubscribed_at, now()) WHERE id = $1', [s.id])
    await db().query("INSERT INTO financials.email_suppressions (organization_id, email, reason, update_id) VALUES ($1, $2, 'unsubscribed', $3) ON CONFLICT (organization_id, email) DO NOTHING", [s.organization_id, s.email, s.update_id])
  })
  return { ok: true, company: s.company, email: s.email, campaign: s.kind === 'campaign' }
})
