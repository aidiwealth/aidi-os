// Wealth client: one listed holding in simple form: the price and its chart for a range, the client's own position
// (units, cost, value, gain, share of their investments) and where they hold it. Works for holdings connected from
// other brokerages (Plaid) and entered by hand. No valuation or buy/sell signals: the portal does not give advice.
// ?client= lets staff preview a client's view.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'wealth_client', 'admin')
  const qy = getQuery(event)
  const cq = String(qy.client ?? '')
  const id = user.roles.includes('admin') && /^[0-9a-f-]{36}$/.test(cq) ? cq : await wmClientOfUser(user.userId)
  if (!id) throw apiError('not_found', 'Not found', 404)
  const symbol = normSymbol(qy.symbol)
  if (!symbolOk(symbol)) throw apiError('not_found', 'Not a symbol we know.', 404)
  // The client's lines for this symbol (by its ticker, or a name that starts with it).
  const lines = (await db().query<{ id: string; name: string; category: string; platform: string | null; currency: string; cost: string | null; current_value: string | null; as_of: string | null; meta: Record<string, any> }>(
    "SELECT id, name, category, platform, currency, cost::text, current_value::text, to_char(as_of, 'YYYY-MM-DD') AS as_of, meta FROM wealth.holdings WHERE wm_client_id = $1 AND status NOT IN ('sold','written_off') AND (upper(meta->>'symbol') = $2 OR name LIKE $3) ORDER BY current_value DESC NULLS LAST",
    [id, symbol, symbol + ' · %'])).rows
  if (!lines.length) throw apiError('not_found', 'You do not hold ' + symbol + '.', 404)
  const invested = Number((await db().query<{ v: string }>("SELECT coalesce(sum(coalesce(current_value, cost, 0)), 0)::text AS v FROM wealth.holdings WHERE wm_client_id = $1 AND status NOT IN ('sold','written_off') AND category NOT IN ('cash','liability') AND currency = 'USD'", [id])).rows[0]?.v ?? 0)
  // Market data (shared reference data, read as the platform).
  const R = ['1D', '1W', '1M', '3M', 'YTD', '1Y', '5Y'] as const
  const r = (R as readonly string[]).includes(String(qy.r)) ? String(qy.r) as typeof R[number] : '1Y'
  const mk = await asPlatform(async () => {
    const i = await ensureInstrument(symbol).catch(() => null)
    if (!i) return null
    await refreshPrices([symbol]).catch(() => 0)
    const q = await quoteOf(i).catch(() => null)
    let points: { t: string; v: number }[] = [], base: number | null = null, intraday = false
    if (r === '1D' || r === '1W') { const p = await intradayPrices(i, r).catch(() => null); if (p && p.length > 1) { points = p; intraday = true; base = r === '1D' ? q?.prev_close ?? p[0]!.v : p[0]!.v } }
    if (!points.length) {
      const days: Record<string, number> = { '1D': 5, '1W': 8, '1M': 31, '3M': 92, '1Y': 366, '5Y': 5 * 366 }
      const from = r === 'YTD' ? new Date().getUTCFullYear() + '-01-01' : new Date(Date.now() - days[r]! * 86400e3).toISOString().slice(0, 10)
      points = (await priceSeries(symbol, from)).map((p) => ({ t: p.d, v: p.close }))
      if (r === '5Y') { const w: typeof points = []; for (const p of points) { const wk = Math.floor(Date.parse(p.t) / (7 * 86400e3)); const l = w[w.length - 1]; if (l && Math.floor(Date.parse(l.t) / (7 * 86400e3)) === wk) w[w.length - 1] = p; else w.push(p) } points = w }
      if (q?.live && points.length && q.as_of.slice(0, 10) > points[points.length - 1]!.t) points.push({ t: q.as_of.slice(0, 10), v: q.price })
      base = points[0]?.v ?? null
    }
    const yr = (await priceSeries(symbol, new Date(Date.now() - 366 * 86400e3).toISOString().slice(0, 10))).map((p) => p.close).concat(q?.price != null ? [q.price] : [])
    const yrStart = yr[0] ?? null
    return { name: i.name, kind: i.kind, exchange: i.exchange, sector: i.sector, quote: q, range: r, intraday, points, base,
      year: yr.length ? { low: Math.min(...yr), high: Math.max(...yr), change: q?.price != null && yrStart ? q.price - yrStart : null, change_pct: q?.price != null && yrStart ? ((q.price - yrStart) / yrStart) * 100 : null } : null }
  })
  const pos = lines.map((l) => ({ id: l.id, name: l.name.includes(' · ') ? l.name.split(' · ').slice(1).join(' · ') : l.name, category: l.category, platform: l.platform, account: l.meta?.account ?? null, qty: l.meta?.qty != null ? Number(l.meta.qty) : null, cost: l.cost == null ? null : Number(l.cost), value: Number(l.current_value ?? l.cost ?? 0), currency: l.currency, as_of: l.as_of, connected: l.meta?.source === 'plaid' }))
  return { symbol, market: mk, positions: pos, invested, name: mk?.name ?? pos[0]?.name ?? symbol }
})
