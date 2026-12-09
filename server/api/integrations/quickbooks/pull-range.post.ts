// Import a range of periods from QuickBooks in one go (each month, quarter or year from `from` to `to`, at most 24):
// for each period its P&L, balance sheet at its end and cash flow, mapped to the lines. Runs in the background; the
// page follows it, then shows the latest period to check and "Save all" for the rest (nothing is saved until then).
import { z } from 'zod'
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10)
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'admin')
  await requireQb()
  await rateLimit('fin_extract', user.userId, 30, 60 * 60 * 1000)
  const b = z.object({ subject: z.string().max(80), period_type: z.enum(['month', 'quarter', 'year']), from: z.string().regex(/^\d{4}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}$/) }).safeParse(await readBody(event))
  if (!b.success || b.data.from > b.data.to) throw apiError('invalid', 'Choose the first and last month.')
  const c = await qbConn(b.data.subject)
  if (!c) throw apiError('not_connected', 'Connect QuickBooks for this entity or company first.', 400)
  // The period ends in the range: every month end; quarter ends (Mar, Jun, Sep, Dec); year ends (31 Dec).
  const ends: string[] = []
  const [fy, fm] = b.data.from.split('-').map(Number) as [number, number], [ty, tm] = b.data.to.split('-').map(Number) as [number, number]
  for (let y = fy, m = fm - 1; y < ty || (y === ty && m <= tm - 1); m++, m > 11 && (m = 0, y++)) {
    if (b.data.period_type === 'month' || (b.data.period_type === 'quarter' && m % 3 === 2) || (b.data.period_type === 'year' && m === 11)) ends.push(lastDay(y, m))
  }
  if (!ends.length) throw apiError('invalid', b.data.period_type === 'year' ? 'The range has no full calendar year (to December).' : 'The range has no full quarter (to March, June, September or December).')
  if (ends.length > 24) throw apiError('invalid', 'Import at most 24 periods at a time (' + ends.length + ' chosen). Choose a shorter range, or yearly or quarterly.')
  const source = 'QuickBooks' + (c.company_name ? ' · ' + c.company_name : '')
  const job = await startAiJob(event, 'quickbooks_range', user.userId, async (set) => {
    const done: Record<string, unknown>[] = [], failed: { period_end: string; why: string }[] = []
    for (const [i, end] of ends.entries()) {
      await set('period', { done: i, total: ends.length, at: end })
      try {
        const r = periodRange(b.data.period_type, end)
        const [pl, bs, cf] = await Promise.all([qbGet(c, '/reports/ProfitAndLoss?start_date=' + r.start + '&end_date=' + r.end + '&accounting_method=Accrual'), qbGet(c, '/reports/BalanceSheet?start_date=' + r.end + '&end_date=' + r.end + '&accounting_method=Accrual'), qbGet(c, '/reports/CashFlow?start_date=' + r.start + '&end_date=' + r.end).catch(() => null)])
        const text = [reportText(pl, 'Profit and Loss'), reportText(bs, 'Balance Sheet'), cf ? reportText(cf, 'Statement of Cash Flows') : ''].join('\n\n')
        const out = await extractStatement(text, b.data.period_type + ' ending ' + end, 'quickbooks:' + c.realm_id)
        done.push({ ...out, more_periods: undefined, period_end: end, period_type: b.data.period_type, kpis: Object.fromEntries(out.kpis.map((k) => [k.name, k.value])) })
      } catch (e) {
        const code = (e as { data?: { error?: { code?: string } } }).data?.error?.code
        if (code === 'quickbooks_reconnect') throw e
        failed.push({ period_end: end, why: (e as { data?: { error?: { message?: string } } }).data?.error?.message ?? 'Could not read or map this period.' })
      }
    }
    await db().query('UPDATE financials.connections SET last_pulled_at = now() WHERE id = $1', [c.id])
    if (!done.length) throw apiError('quickbooks_error', failed[0]?.why ?? 'Nothing could be read from QuickBooks.', 502)
    const main = done[done.length - 1]!
    return { ...main, source, subject: b.data.subject, more_periods: done.slice(0, -1).map((p) => ({ period_end: p.period_end, period_type: p.period_type, lines: p.lines, kpis: p.kpis, categories: p.categories })), failed }
  }, (err) => {
    const e = err as { data?: { error?: { code?: string; message?: string } } }
    const code = e.data?.error?.code
    if (code === 'quickbooks_reconnect') return { message: e.data?.error?.message ?? 'QuickBooks needs to be connected again.', advice: ['Connect QuickBooks again for this company, then import.'], code }
    if (code && e.data?.error?.message) return { message: e.data.error.message, advice: ['Try again in a minute.'], code }
    return { message: 'Could not import from QuickBooks.', advice: ['Try again, or a shorter range.'] }
  })
  return { job, periods: ends.length }
})
