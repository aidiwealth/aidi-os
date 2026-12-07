// Start connecting a brokerage: a Plaid Link token for investments (holdings), not bank transactions.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  if (!plaidOn()) throw apiError('plaid_off', 'Plaid is not set up on this server.', 503)
  const r = await plaid<{ link_token: string }>('/link/token/create', { client_name: 'Aidi', user: { client_user_id: user.userId }, country_codes: ['US'], language: 'en', products: ['investments'] })
  return { link_token: r.link_token }
})
