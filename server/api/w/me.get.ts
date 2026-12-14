// Wealth client portal: the signed-in client's own household only.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'wealth_client', 'admin')
  const q = String(getQuery(event).client ?? '')
  const id = user.roles.includes('admin') && /^[0-9a-f-]{36}$/.test(q) ? q : await wmClientOfUser(user.userId)
  if (!id) throw apiError('not_found', 'Your wealth account is not set up yet. Contact Aidi Wealth.', 404)
  const c = (await db().query("SELECT id, name, kind, country, model, status, kyc_status, contact_name, email, risk_profile, risk_set_by, to_char(risk_set_at, 'YYYY-MM-DD') AS risk_set_at, assets_off FROM wm.clients WHERE id = $1", [id])).rows[0]
  const cfg = await wmSettings(), cc = cfg[(c.country as 'US' | 'NG')]
  const summary = await clientSummary(id)
  return { client: c, onboarding: await onboardingStatus(id), account_later: !!(await db().query("SELECT 1 FROM wm.onboarding WHERE client_id = $1 AND status = 'done' AND account_status = 'later'", [id])).rowCount, summary, setup: await clientSetup(id, summary as Record<string, any>), client_ai: cc.client_ai !== false, family_link: (await db().query("SELECT created_at FROM wm.view_links WHERE client_id = $1 AND NOT revoked ORDER BY created_at DESC LIMIT 1", [id])).rows[0] ?? null, views_total: Number((await db().query<{ n: string }>('SELECT count(*)::text AS n FROM wm.views WHERE client_id = $1', [id])).rows[0]?.n ?? 0), members: (await db().query('SELECT id, name, relationship, email FROM wm.members WHERE client_id = $1', [id])).rows,
    views: (await db().query('SELECT name, email, viewed_at FROM wm.views WHERE client_id = $1 ORDER BY viewed_at DESC LIMIT 30', [id])).rows,
    features: { brokers: c.country === 'US' && plaidOn() && (await plaidInvestmentsOn()), plaid: cc.plaid && plaidOn(), savings: cc.savings, trading: c.country === 'US' ? cc.alpaca : cc.busha, wallet: (c.country === 'NG' && !!cc.nomba) || (c.country === 'US' && cc.alpaca), savings_rate: cc.savings_rate } }
})
