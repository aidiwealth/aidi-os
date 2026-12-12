// A company's public investor page: its story, chosen metrics with trends, deck and contact. Views are counted.
import { rollUp, withSecurities } from '~/shared/fin-view'
export default defineEventHandler(async (event) => {
  const slug = String(getRouterParam(event, 'slug') ?? '').toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) throw apiError('not_found', 'This page does not exist.', 404)
  const r = await asPlatform(() => db().query<{ organization_id: string; published: boolean; headline: string | null; about: string | null; website: string | null; deck_url: string | null; contact_email: string | null; metrics: string[]; period_type: string; notify: boolean }>(
    `SELECT p.room_link_id, p.slug AS page_slug, p.deck_id, p.board_id, p.forecast_id, p.forecast_group, p.email_gate, p.captable_id, p.captable_detail, p.logo_id, p.cover_id, p.show_sectors, p.show_logo, p.show_cover, p.organization_id, p.published, p.headline, p.about, p.website, p.deck_url, p.contact_email, p.metrics, p.period_type, (p.last_viewed_at IS NULL OR p.last_viewed_at < now() - interval '6 hours') AS notify
       FROM financials.public_pages p JOIN core.organizations o ON o.id = p.organization_id AND o.status = ANY($2::text[]) WHERE p.slug = $1`, [slug, LIVE_ORG_STATUSES]))
  const p = r.rows[0]
  if (!p || !p.published) throw apiError('not_found', 'This page does not exist.', 404)
  setOrgContext(p.organization_id)
  const org = (await currentOrg())!
  const branding = await brandingOf(p.organization_id)
  // Email first (when the page asks for it): the visitor sees the page's name and line, and a light veil over the rest.
  if ((p as unknown as { email_gate: boolean }).email_gate && !(await pageAccessOk(event, p.organization_id))) {
    const lid0 = await companyLogoId()
    return { gated: true, email_gate: true, nda: null, branding, company: org.name, headline: p.headline, about: null, website: null, deck_url: null, contact_email: null, period_type: p.period_type, currency: 'USD', metrics: [], updates: [], logo: lid0 && (p as unknown as { show_logo?: boolean }).show_logo !== false ? brands()[hostBrand(event)].url + '/api/public/media/' + lid0 : null, workspace: await publicWorkspace() }
  }
  if (ndaOn(branding, 'page') && !(await ndaSigned(p.organization_id, getQuery(event).nda))) return { gated: true, nda: { required: true, text: branding.nda_text, key: branding.org_key }, branding, company: org.name, headline: null, about: null, website: null, deck_url: null, contact_email: null, period_type: 'month', currency: 'USD', metrics: [], updates: [], workspace: await publicWorkspace() }
  // The group's figures when the company has subsidiaries (customers combined across them too), else the company's.
  const is = await investorSubject(), inGroup = <T>(fn: () => Promise<T>) => (is.subject === 'group' ? withAllCompanies(fn) : fn())
  // Figures are cached for 5 minutes per workspace so the page opens quickly; the page's own text never is.
  const T0 = Date.now(), ok = p.organization_id, M = 5 * 60 * 1000
  // Quarters and years: the company's own quarterly or yearly statements, or its months added up when it only keeps
  // months (the period still under way is left out until it ends).
  const stmts = (pt: string) => memo('pstmt:' + ok + ':' + is.subject + ':' + pt + ':' + is.currency, M, () => loadStatements(is.subject!, pt, is.currency))
  let rows: { period_end: string; period_type: string; currency: string; lines: Record<string, number | null | undefined>; kpis?: Record<string, number> | null }[] = []
  if (is.subject) {
    if (p.period_type === 'month') rows = await stmts('month')
    else {
      const own = await stmts(p.period_type), by = p.period_type === 'year' ? 'year' : 'quarter'
      const months = (await stmts('month')).map((x) => ({ period_end: x.period_end, period_type: 'month', currency: x.currency, lines: x.lines as Record<string, number | null | undefined>, kpis: (x.kpis ?? {}) as Record<string, number>, derived: {} }))
      const rolled = rollUp(months, by), need = by === 'year' ? 12 : 3
      while (rolled.length > 1 && (rolled[rolled.length - 1]!.months ?? need) < need) rolled.pop()
      rows = own.length >= rolled.length ? own : rolled
    }
    rows = rows.slice(-12)
  }
  // Treasury bills and other marketable securities counted with cash, when the company chose that for investors.
  const sec = await investorCashPolicy()
  const fig = (x: (typeof rows)[number]) => withSecurities(derive(x.lines as never, x.period_type) as Record<string, number | null>, sec)
  // Financial figures from the statements; customer metrics (retention, recurring revenue…) and the company's own KPIs
  // at the end of each period.
  // Only what the company's plan includes: on Free, the basic figures; boards, updates and customer sectors need their features.
  const on = await enabledModules(), free = await onFreePlan()
  p.metrics = p.metrics.filter((m) => metricOnPlan(m, free) && (!isCustKey(m) || on.has('fin_customers')))
  const cust = await memo('cust:' + ok + ':' + p.metrics.join(',') + ':' + rows.length, M, () => inGroup(() => customerSeries(p.metrics.filter(isCustKey), rows.map((x) => x.period_end.slice(0, 7)))))
  const metrics = p.metrics.filter(isMetricKey).map((m) => ({ key: m, label: metricLabel(m), unit: metricUnit(m), points: rows.map((x, i) => ({ period: x.period_end, value: m in CUST_METRICS ? cust[m]?.[i] ?? null : m.startsWith('kpi:') ? (typeof x.kpis?.[m.slice(4)] === 'number' ? x.kpis[m.slice(4)]! : null) : fig(x)[m] ?? null })) }))
  const sectors = (p as unknown as { show_sectors?: boolean }).show_sectors && on.has('fin_customers') ? await memo('sect:' + ok, M, () => inGroup(() => sectorShares())).catch(() => null) : null
  await db().query('UPDATE financials.public_pages SET views = views + 1, last_viewed_at = now() WHERE organization_id = $1', [p.organization_id])
  if (p.notify) { const to = await orgNotifyEmails(); for (const e of to) sendShareViewedEmail(e, org.name + ' investor page', brands().finvry.url + '/investor-page').catch(() => {}) }
  const updates = on.has('updates') ? (await db().query("SELECT id, title, to_char(published_at, 'YYYY-MM-DD') AS published_at FROM financials.updates WHERE status = 'published' ORDER BY period_end DESC LIMIT 12")).rows : []
  const chosenDeck = (p as unknown as { deck_id: string | null }).deck_id
  const rl = (p as unknown as { room_link_id: string | null }).room_link_id
  const roomRow = rl ? (await db().query<{ slug: string | null; dead: boolean }>('SELECT slug, (revoked OR (expires_at IS NOT NULL AND expires_at < now())) AS dead FROM fundraise.links WHERE id = $1', [rl])).rows[0] : undefined
  const kindRow = (await asPlatform(() => db().query<{ kind: string }>('SELECT kind FROM core.organizations WHERE id = $1', [p.organization_id]))).rows[0]
  const appBase = kindRow?.kind === 'company' ? brands().finvry.url : brands().aidi.url
  // A pasted link to one of our own decks that was archived or replaced by a new link: use the current deck instead.
  const own = p.deck_url?.match(/\/deck\/([A-Za-z0-9_-]{12,40})\/?$/)?.[1]
  if (own && !(await db().query('SELECT 1 FROM fundraise.decks WHERE token = $1 AND active', [own])).rowCount) p.deck_url = null
  const mainDeck = p.deck_url && !chosenDeck ? null : (await db().query<{ token: string }>('SELECT token FROM fundraise.decks WHERE active AND ($1::uuid IS NULL OR id = $1) ORDER BY primary_deck DESC, updated_at DESC LIMIT 1', [chosenDeck]).catch(() => ({ rows: [] as { token: string }[] }))).rows[0]
  const bid = (p as unknown as { board_id: string | null }).board_id
  const bRow = bid && on.has('boards') ? (await db().query<{ name: string; kpis: string[]; charts: BoardChart[]; period: string; count: number }>('SELECT name, kpis, charts, period, count FROM financials.boards WHERE id = $1', [bid])).rows[0] : undefined
  const board = bRow ? { name: bRow.name, data: await memo('board:' + ok + ':' + bid, M, () => boardData(bRow.kpis, bRow.charts, bRow.period, bRow.count)), metrics: BOARD_METRICS } : null
  // A forecast and the cap table, when chosen (and the company's plan still includes them).
  const pp = p as unknown as { forecast_id: string | null; forecast_group: boolean; captable_id: string | null; captable_detail: 'summary' | 'holders' }
  const fRow = pp.forecast_id && on.has('forecast') ? (await db().query<{ name: string; assumptions: unknown; updated_at: string }>('SELECT name, assumptions, updated_at FROM financials.forecasts WHERE id = $1', [pp.forecast_id])).rows[0] : undefined
  const forecast = fRow ? { name: fRow.name, assumptions: fRow.assumptions, updated_at: fRow.updated_at } : null
  // The group forecast: each company's forecast in the reporting currency, added together (only what is needed to draw
  // it: company names, rates and the forecasts in use).
  let forecast_group = null as null | { currency: string; name: string; companies: unknown[] }
  if (pp.forecast_group && on.has('forecast')) {
    const ents = await custEntities()
    if (ents.length > 1) {
      const base = (org.settings.currency as string) || 'USD'
      const gf = await memo('pgf:' + ok, M, async () => groupForecast({ group: true, entity: null, name: await groupName(), currency: (org.settings.reporting_currency as string) || base, main: false, companies: ents }))
      forecast_group = { currency: gf.currency, name: gf.name, companies: gf.companies.map((c) => ({ id: c.id, name: c.name, currency: c.currency, main: c.main, per: c.per, rate_source: c.rate_source, forecasts: [], use: c.use ? { id: c.use.id, name: c.use.name, assumptions: c.use.assumptions } : null })) }
    }
  }
  // Invite-only parts (the data room, the cap table) stay shut until the visitor proves an email on the company's list.
  const inv = await inviteOnly(ok), viewer = inv.size ? await invitedViewer(event, ok) : null
  const shut = (part: Locked) => inv.has(part) && !viewer
  let captable: unknown = null
  if (pp.captable_id && on.has('equity') && !shut('captable')) {
    const ct = (await db().query<{ name: string }>('SELECT name FROM equity.captables WHERE id = $1', [pp.captable_id])).rows[0]
    if (ct) { const d = await memo('pct:' + ok + ':' + pp.captable_id, M, () => loadCapTable(pp.captable_id!)); captable = { name: ct.name, detail: pp.captable_detail, ...(pp.captable_detail === 'holders' ? { data: { ...d, holders: d.holders.map((h) => ({ id: h.id, name: h.name, kind: h.kind })) } } : { groups: capGroups(d) }) } }
  }
  // Images come from the host the page is on: an Aidi OS page could not load them from app.finvry.com (its security policy).
  const mediaUrl = (x: string | null) => (x ? brands()[hostBrand(event)].url + '/api/public/media/' + x : null)
  const roomUrl = roomRow && !roomRow.dead && roomRow.slug ? appBase + '/' + (p as unknown as { page_slug: string }).page_slug + '/' + roomRow.slug : null
  // Link previews can't show SVG, so the preview image is the logo only when it is a bitmap.
  const lid = await companyLogoId()
  const lmime = lid ? (await asPlatform(() => db().query<{ mime_type: string }>('SELECT mime_type FROM core.documents WHERE id = $1', [lid]))).rows[0]?.mime_type ?? '' : ''
  const og_image = lid && /^image\/(png|jpe?g|webp|gif)$/.test(lmime) ? mediaUrl(lid) : null
  const financials = await memo('ifin:' + ok, M, () => investorFinancials()).catch(() => null)
  setHeader(event, 'Server-Timing', 'page;dur=' + (Date.now() - T0))
  const invite = inv.size ? { viewer: viewer === 'team' ? null : viewer, team: viewer === 'team', room: !!roomUrl && shut('room'), captable: !!pp.captable_id && on.has('equity') && shut('captable') } : null
  return { invite, sectors, financials, forecast, forecast_group, captable, og_image, room_url: roomUrl, board, logo: (p as unknown as { show_logo?: boolean }).show_logo !== false ? mediaUrl(lid) : null, cover: (p as unknown as { show_cover?: boolean }).show_cover !== false ? mediaUrl((p as unknown as { cover_id: string | null }).cover_id) : null, gated: false, branding, updates, company: org.name, headline: p.headline, about: p.about, website: p.website, deck_url: (chosenDeck && mainDeck ? appBase + '/deck/' + mainDeck.token : null) || p.deck_url || (mainDeck ? appBase + '/deck/' + mainDeck.token : null), contact_email: p.contact_email, period_type: p.period_type,
    currency: rows[rows.length - 1]?.currency ?? is.currency, metrics, workspace: await publicWorkspace() }
})
