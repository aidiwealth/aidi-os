// Start connecting a brokerage: a Plaid Link token for investment accounts (its own flow; bank connections are not
// touched and never ask for Investments). With our webhook, and the OAuth redirect when one is set
// (NUXT_PLAID_REDIRECT_URI, registered in the Plaid dashboard), for Schwab and other OAuth brokerages.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  if (!plaidOn()) throw apiError('plaid_off', 'Plaid is not set up on this server.', 503)
  if (!(await plaidInvestmentsOn())) throw apiError('off', 'Investment accounts are switched off. Turn them on in Platform → Settings.', 403)
  const org = (await currentOrg())!
  const redirect = String(useRuntimeConfig().plaidRedirectUri ?? '')
  // Sign in again to a brokerage that needs it (Plaid's update mode, with that connection's token).
  const again = String(((await readBody(event).catch(() => ({}))) as { link?: string } | null)?.link ?? '')
  if (/^[0-9a-f-]{36}$/.test(again)) {
    const l = (await db().query<{ access_token_enc: string }>('SELECT access_token_enc FROM wealth.brokerage_links WHERE id = $1', [again])).rows[0]
    if (!l) throw apiError('not_found', 'Not found', 404)
    const u = await plaid<{ link_token: string }>('/link/token/create', { client_name: org.kind === 'company' ? businessName() : 'Aidi', user: { client_user_id: user.userId }, country_codes: ['US'], language: 'en', access_token: decryptText(l.access_token_enc),
      webhook: getRequestURL(event).origin + '/api/public/webhooks/plaid', ...(redirect ? { redirect_uri: redirect } : {}) })
    return { link_token: u.link_token, update: true }
  }
  const r = await plaid<{ link_token: string }>('/link/token/create', { client_name: org.kind === 'company' ? businessName() : 'Aidi', user: { client_user_id: user.userId }, country_codes: ['US'], language: 'en', products: ['investments'],
    webhook: getRequestURL(event).origin + '/api/public/webhooks/plaid', ...(redirect ? { redirect_uri: redirect } : {}) })
  return { link_token: r.link_token }
})
