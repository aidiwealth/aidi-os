// The company's investor page settings (a draft is suggested if none exists yet).
export default defineEventHandler(async (event) => {
  await requireRole(event, 'gp', 'team')
  const org = (await currentOrg())!
  const r = await db().query('SELECT slug, published, headline, about, website, deck_url, contact_email, metrics, period_type, views, last_viewed_at, logo_id, cover_id, board_id, deck_id, room_link_id, forecast_id, forecast_group, email_gate, invite_only, captable_id, captable_detail, show_sectors, show_logo, show_cover FROM financials.public_pages LIMIT 1')
  const slug = org.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || org.slug
  // Each part on its own, all at once rather than one after another.
  const [room, cash_sec, visitors, ents, metrics, me, invites] = await Promise.all([
    (async () => { const on = await enabledModules(); if (!on.has('fundraising')) return { available: false }
      const lid = (r.rows[0] as { room_link_id?: string | null } | undefined)?.room_link_id
      const l = lid ? (await db().query<{ views: number; revoked: boolean; room_id: string }>('SELECT views, revoked, room_id FROM fundraise.links WHERE id = $1', [lid])).rows[0] : undefined
      const rooms = (await db().query<{ id: string; name: string; files: number }>('SELECT r.id, r.name, (SELECT count(*)::int FROM fundraise.files f WHERE f.room_id = r.id) AS files FROM fundraise.rooms r ORDER BY r.created_at')).rows
      const room_id = l?.room_id ?? rooms[0]?.id ?? null
      return { available: true, rooms, room_id, files: rooms.find((x) => x.id === room_id)?.files ?? 0, on: !!l && !l.revoked, views: l?.views ?? 0 } })(),
    (async () => ({ has: !!(await db().query("SELECT 1 FROM financials.statements WHERE coalesce((lines->>'investments')::numeric, 0) <> 0 LIMIT 1").catch(() => ({ rowCount: 0 }))).rowCount, on: await investorCashPolicy() }))(),
    (async () => { const v = await db().query<{ email: string; name: string | null; created_at: string; last_viewed_at: string; views: number }>('SELECT email, name, created_at, last_viewed_at, views FROM financials.page_access ORDER BY last_viewed_at DESC LIMIT 50').catch(() => ({ rows: [] })); const n = (await db().query<{ n: number }>('SELECT count(*)::int AS n FROM financials.page_access').catch(() => ({ rows: [{ n: 0 }] }))).rows[0]?.n ?? 0; return { total: n, recent: v.rows } })(),
    custEntities().catch(() => []),
    metricCatalog(),
    currentOrg(),
    db().query<{ id: string; email: string; status: string; name: string | null; company: string | null; note: string | null; invited_at: string | null; requested_at: string | null; last_seen_at: string | null; views: number }>("SELECT id, email, status, name, company, note, invited_at, requested_at, last_seen_at, views FROM financials.page_invites WHERE status <> 'declined' ORDER BY status = 'requested' DESC, coalesce(requested_at, invited_at, created_at) DESC LIMIT 500").then((x) => x.rows).catch(() => [])])
  return { page: r.rows[0] ?? { slug, published: false, headline: '', about: '', website: '', deck_url: '', contact_email: '', metrics: ['revenue', 'gross_margin', 'net_income', 'cash'], period_type: 'month', views: 0, last_viewed_at: null },
    room, cash_sec, visitors, invites, group_forecast: ents.length > 1,
    exists: !!r.rows[0], base: (me?.kind === 'company' ? brands().finvry.url : brands().aidi.url) + '/c/', metrics: metrics.map((m) => ({ key: m.key, label: m.label, group: m.group })), company: org.name }
})
