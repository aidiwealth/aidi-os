// Move a signed-in person to their own address without signing in again: Aidi Wealth clients to the client portal
// (app.joinaidi.com), everyone else to the Aidi OS address. Cookies cannot cross domains, so a one-minute, single-use
// token carries a new session over (as between Finvry and Aidi OS); `next` is the page to open there.
export default defineEventHandler(async (event) => {
  const s = await requireUser(event).catch(() => null)
  const cfg = useRuntimeConfig().public
  const clientOnly = !!s?.roles.length && s.roles.every((r) => r === 'wealth_client')
  const base = String(clientOnly ? cfg.clientBaseUrl || cfg.appBaseUrl : cfg.appBaseUrl)
  const raw = String(getQuery(event).next ?? '/')
  const next = raw.startsWith('/') && !raw.startsWith('//') ? raw.slice(0, 500) : '/'
  if (!s) return sendRedirect(event, base + '/login', 302)
  const { token } = await sessionHandoff(event, s.userId, s.email, s.orgId, 'aidi')
  return sendRedirect(event, base + '/api/auth/handoff?t=' + encodeURIComponent(token) + '&next=' + encodeURIComponent(next), 302)
})
