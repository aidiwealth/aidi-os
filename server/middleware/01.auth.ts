// Every /api route needs a signed-in user unless it is on this allow-list (public endpoints sit above the gate).
// The signed-in person's workspace becomes the database context for the whole request.
const PUBLIC = ['/api/ping', '/api/health', '/api/auth/request', '/api/auth/verify-otp', '/api/auth/magic', '/api/auth/logout', '/api/auth/return', '/api/auth/handoff']
// GP2: Aidi Ventures' venture capital only (pitches, pipeline, portfolio, funds and LPs, credit, VC analytics, plus
// tasks, meeting minutes, LP and partner contacts, LP reports, decks and the investor page). Inside
// those areas it works as a GP; sign-in, its own account, the menu, notifications and Overview stay open; everything
// else answers "no access". Deal and loan files, and the fund vehicles to pick from, are opened narrowly (see the routes).
const GP2_VC = /^\/api\/(deals|pipeline|portfolio|funds|vc|credit|analytics|tasks|meetings|crm|updates|investors|investor-page|sharing|documents\/decks|media|charts|company\/logo|financials)(\/|$)/
// Aidi AI runs on GP2's own access: it is offered only the tools for the areas GP2 can use.
const GP2_OPEN = /^\/api\/(auth|account|modules|notifications|overview|ai)(\/|$)/
const GP2_NARROW = /^\/api\/(documents\/[0-9a-f-]{36}\/download|entities)$/
const SUPPORT_OK = /^\/api\/(auth\/(logout|return)|notifications\/seen)$/
const SUPPORT_NEVER = /^\/api\/(wallet|billing|company\/plan|company\/partner|api-keys|account|admin|integrations|plaid|auth|team|modules|settings\/(security|mfa))(\/|$)|\/(e?sign|signature)(\/|$)/
export default defineEventHandler(async (event) => {
  event.context.orgId = null
  event.context.dbBypass = false
  const path = getRequestURL(event).pathname
  if (!path.startsWith('/api/') || PUBLIC.includes(path) || path === '/api/auth/mfa-verify' || path.startsWith('/api/public/') || path.startsWith('/api/v1/') || path === '/api/mcp') return
  const cached = await readSession(event)
  if (!cached) throw apiError('unauthorized', 'Sign in required', 401)
  // A per-request copy: roles added for this request must never reach the cached session.
  const s = { ...cached, roles: [...cached.roles] }
  // The services desk role works the services area as team; elsewhere (records of other modules, the group library) it
  // keeps its own role. Documents: only downloading services and support files.
  if (s.roles.includes('services') && /^\/api\/(services|cs-analytics)(\/|$)/.test(path)) s.roles = [...s.roles, 'team']
  if (s.roles.includes('gp2') && !s.roles.some((r) => ['admin', 'gp', 'team', 'family', 'services'].includes(r))) {
    event.context.gp2Only = true
    if (GP2_VC.test(path)) s.roles = [...s.roles, 'gp']
    else if (GP2_NARROW.test(path) && event.method === 'GET') { s.roles = [...s.roles, 'gp']; event.context.gp2 = true }
    else if (!GP2_OPEN.test(path)) throw apiError('forbidden', 'Your access covers Aidi Ventures venture capital only.', 403)
  }
  // Support access ("Log in as"): view only unless changes were allowed when it started. Money, plan and billing,
  // keys, team and sign-in settings, switching workspace and signing documents are never done on someone's behalf.
  if (s.support && !['GET', 'HEAD', 'OPTIONS'].includes(event.method) && !SUPPORT_OK.test(path)) {
    if (SUPPORT_NEVER.test(path)) throw apiError('support_blocked', 'Support access cannot do this on the customer\'s behalf. Ask them to do it.', 403)
    if (!s.support.canEdit) throw apiError('support_view_only', 'View only: this support access cannot make changes. End it and start again with changes allowed.', 403)
  }
  event.context.user = s
  event.context.orgId = s.orgId
  // Finvry: two-step verification must be on before anything else (signing in, the menu and set-up itself still work).
  if (!/^\/api\/(auth|account|modules|notifications)(\/|$)/.test(path) && await mfaRequired(event, s)) throw apiError('mfa_setup_required', 'Turn on two-step verification to continue.', 403)
  event.context.entityScope = ''
  event.context.custEntity = ''
  // Roles limited to an entity see only that company, or that company and its subsidiaries when the role says so
  // (admins and unscoped roles see everything).
  // Credit is the venture fund's lending book: every team role works the whole book, whatever companies they are
  // limited to elsewhere.
  if (s.orgId && !s.roles.includes('admin') && !/^\/api\/credit(\/|$)/.test(path)) {
    const sc = (await asPlatform(() => db().query<{ global: boolean; tree: string[] | null; only: string[] | null }>(
      `SELECT bool_or(scope_entity_id IS NULL) AS global, array_agg(DISTINCT scope_entity_id) FILTER (WHERE scope_entity_id IS NOT NULL AND include_subsidiaries) AS tree,
              array_agg(DISTINCT scope_entity_id) FILTER (WHERE scope_entity_id IS NOT NULL AND NOT include_subsidiaries) AS only FROM core.user_roles WHERE user_id = $1 AND organization_id = $2`, [s.userId, s.orgId]))).rows[0]
    if (sc && !sc.global && (sc.tree?.length || sc.only?.length)) {
      const all = sc.tree?.length ? (await asPlatform(() => db().query<{ id: string }>('WITH RECURSIVE t AS (SELECT id FROM core.entities WHERE id = ANY($1::uuid[]) UNION SELECT e.id FROM core.entities e JOIN t ON e.parent_id = t.id) SELECT id FROM t', [sc.tree]))).rows.map((r) => r.id) : []
      event.context.entityScope = [...new Set([...all, ...(sc.only ?? [])])].join(',') || '00000000-0000-0000-0000-000000000000'
    }
  }
  // GP2 sees the meeting minutes of the venture side only (Aidi Ventures and the companies under it, funds and SPVs),
  // plus meetings it created or attended — unless an admin already limited the role to particular companies.
  if (event.context.gp2Only && !event.context.entityScope && /^\/api\/meetings(\/|$)/.test(path)) {
    const v = (await asPlatform(() => db().query<{ id: string }>(`WITH RECURSIVE t AS (SELECT id FROM core.entities WHERE organization_id = $1 AND (name ILIKE 'aidi ventures%' OR kind IN ('fund', 'spv'))
      UNION SELECT e.id FROM core.entities e JOIN t ON e.parent_id = t.id) SELECT id FROM t`, [s.orgId]))).rows.map((r) => r.id)
    event.context.entityScope = v.join(',') || '00000000-0000-0000-0000-000000000000'
  }
  // GP2 reads the books of the venture companies only (set in the workspace as gp2_financial_entities, db 221): the
  // database then holds every financials read to those companies.
  if (event.context.gp2Only && !event.context.entityScope && /^\/api\/financials(\/|$)/.test(path)) {
    const ids = (await asPlatform(() => db().query<{ ids: string[] | null }>("SELECT ARRAY(SELECT jsonb_array_elements_text(coalesce(settings->'gp2_financial_entities', '[]'::jsonb))) AS ids FROM core.organizations WHERE id = $1", [s.orgId]))).rows[0]?.ids ?? []
    event.context.entityScope = ids.join(',') || '00000000-0000-0000-0000-000000000000'
  }
  // Customer revenue is kept per company: work out which one (or the whole group) this request is for.
  if (s.orgId && (/^\/api\/financials(\/|$)/.test(path) || getQuery(event).cust !== undefined || event.context.entityScope)) event.context.custEntity = await resolveCustEntity(event)
})
