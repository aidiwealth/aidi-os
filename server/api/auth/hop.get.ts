import { orgScopeSql } from '~/server/utils/session'
// Move a signed-in person to their own address without signing in again: Aidi clients to the client portal
// (app.joinaidi.com), companies on joinaidi.com to Aidi Business (business.joinaidi.com), everyone else to the Aidi OS
// address. `org` opens that workspace there (the Aidi | Aidi Business switch). Cookies cannot cross domains, so a
// one-minute, single-use token carries a new session over (as between Finvry and Aidi OS); `next` is the page to open.
export default defineEventHandler(async (event) => {
  const s = await requireUser(event).catch(() => null)
  const cfg = useRuntimeConfig().public
  const q = getQuery(event)
  const raw = String(q.next ?? '/')
  const next = raw.startsWith('/') && !raw.startsWith('//') ? raw.slice(0, 500) : '/'
  const joinaidi = portalHost(event) || bizHost(event)
  let orgId = s?.orgId ?? null, kind = ''
  if (s && typeof q.org === 'string' && /^[0-9a-f-]{36}$/.test(q.org)) {
    const r = await asPlatform(() => db().query<{ kind: string }>(
      `SELECT o.kind FROM core.memberships m JOIN core.organizations o ON o.id = m.organization_id
        WHERE m.user_id = $1 AND m.organization_id = $2 AND m.status = 'active' AND o.status = ANY($3::text[]) ${orgScopeSql(event)}`, [s.userId, q.org, LIVE_ORG_STATUSES]))
    if (r.rowCount) { orgId = q.org; kind = r.rows[0]!.kind }
  } else if (orgId) kind = (await asPlatform(() => db().query<{ kind: string }>('SELECT kind FROM core.organizations WHERE id = $1', [orgId]))).rows[0]?.kind ?? ''
  // Wealth-client roles only in the workspace being opened: the client portal; other roles: Aidi OS.
  let roles = s?.roles ?? []
  if (s && orgId && orgId !== s.orgId) roles = (await asPlatform(() => db().query<{ role_code: string }>('SELECT role_code FROM core.user_roles WHERE user_id = $1 AND organization_id = $2', [s.userId, orgId]))).rows.map((x) => x.role_code)
  const clientOnly = !!roles.length && roles.every((r) => r === 'wealth_client')
  const toBiz = joinaidi && kind === 'company'
  const base = String(toBiz ? cfg.businessBaseUrl : clientOnly ? cfg.clientBaseUrl || cfg.appBaseUrl : cfg.appBaseUrl)
  if (!s) return sendRedirect(event, base + '/login', 302)
  const { token } = await sessionHandoff(event, s.userId, s.email, orgId, toBiz ? 'finvry' : 'aidi')
  return sendRedirect(event, base + '/api/auth/handoff?t=' + encodeURIComponent(token) + '&next=' + encodeURIComponent(next), 302)
})
