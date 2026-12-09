// Pull a period from QuickBooks (P&L for the period, balance sheet at its end, cash flow) and propose the lines.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'admin')
  await requireQb()
  await rateLimit('fin_extract', user.userId, 30, 60 * 60 * 1000)
  const b = z.object({ subject: z.string().max(80), period_type: z.enum(['month', 'quarter', 'year']), period_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Choose the period first.')
  const c = await qbConn(b.data.subject)
  if (!c) throw apiError('not_connected', 'Connect QuickBooks for this entity or company first.', 400)
  const r = periodRange(b.data.period_type, b.data.period_end)
  // Reading three QuickBooks reports and mapping them with AI can take longer than a web request may stay open (it gave
  // 504s), so it runs in the background and the page follows it (/api/ai-jobs/[id]).
  const job = await startAiJob(event, 'quickbooks_pull', user.userId, async (set) => {
    await set('reports')
    const [pl, bs, cf] = await Promise.all([qbGet(c, '/reports/ProfitAndLoss?start_date=' + r.start + '&end_date=' + r.end + '&accounting_method=Accrual'), qbGet(c, '/reports/BalanceSheet?start_date=' + r.end + '&end_date=' + r.end + '&accounting_method=Accrual'), qbGet(c, '/reports/CashFlow?start_date=' + r.start + '&end_date=' + r.end).catch(() => null)])
    const text = [reportText(pl, 'Profit and Loss'), reportText(bs, 'Balance Sheet'), cf ? reportText(cf, 'Statement of Cash Flows') : ''].join('\n\n')
    await db().query('UPDATE financials.connections SET last_pulled_at = now() WHERE id = $1', [c.id])
    await set('mapping')
    const out = await extractStatement(text, b.data.period_type + ' ending ' + b.data.period_end, 'quickbooks:' + c.realm_id)
    return { ...out, period_end: b.data.period_end, period_type: b.data.period_type, kpis: Object.fromEntries(out.kpis.map((k) => [k.name, k.value])), source: 'QuickBooks' + (c.company_name ? ' · ' + c.company_name : ''), subject: b.data.subject }
  }, (err) => {
    const e = err as { data?: { error?: { code?: string; message?: string } }; statusCode?: number }
    const code = e.data?.error?.code
    if (code === 'quickbooks_reconnect') return { message: e.data?.error?.message ?? 'QuickBooks needs to be connected again.', advice: ['Connect QuickBooks again for this company, then pull.'], code }
    if (code && e.data?.error?.message) return { message: e.data.error.message, advice: ['Try again in a minute.'], code }
    console.error('[financials] qb pull', (err as Error).message)
    return { message: 'Could not map the QuickBooks reports automatically.', advice: ['Try again, or enter the figures by hand.'] }
  })
  return { job }
})
