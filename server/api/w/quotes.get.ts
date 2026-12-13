// Live price and today's move for a list of symbols (?s=VUG,AAPL), for the holdings list. Shared market data, read as
// the platform; symbols that can't be priced are left out.
export default defineEventHandler(async (event) => {
  await requireRole(event, 'wealth_client', 'admin')
  const syms = [...new Set(String(getQuery(event).s ?? '').split(',').map((x) => normSymbol(x)).filter((x) => symbolOk(x)))].slice(0, 60)
  const out: Record<string, { price: number; change_pct: number | null }> = {}
  if (!syms.length) return out
  await asPlatform(async () => {
    await refreshPrices(syms).catch(() => 0)
    await Promise.all(syms.map(async (s) => { const i = await ensureInstrument(s).catch(() => null); if (!i) return; const q = await quoteOf(i).catch(() => null); if (q) out[s] = { price: q.price, change_pct: q.change_pct ?? null } }))
  })
  return out
})
