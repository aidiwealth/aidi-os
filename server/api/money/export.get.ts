// Money downloads: a statement or date range as PDF, CSV or QuickBooks (.qbo), and the account letter.
export default defineEventHandler(async (event) => {
  const { user, c } = await moneyCtx(event)
  const q = getQuery(event), f = String(q.format ?? 'pdf')
  const iso = (s: unknown) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null)
  const to = iso(q.to) ?? new Date().toISOString().slice(0, 10), from = iso(q.from) ?? to.slice(0, 8) + '01'
  if (from > to) throw apiError('invalid', 'The start date is after the end date.')
  const name = (c.name || 'Aidi Business').replace(/[^A-Za-z0-9 ._-]/g, '').trim()
  const file = (body: string | Uint8Array, type: string, fn: string) => { setHeader(event, 'Content-Type', type); setHeader(event, 'Content-Disposition', 'attachment; filename="' + fn + '"'); return typeof body === 'string' ? body : Buffer.from(body) }
  return inAidi(async () => {
    await audit({ event, actorUserId: user.userId, action: 'money.export', objectType: 'wm_client', objectId: c.id, detail: { format: f, from, to } })
    if (f === 'letter') return file(await moneyLetterPdf(c.id, await accountDetails(c.id, c.country)), 'application/pdf', name + ' account letter.pdf')
    if (f === 'pdf') return file(await moneyStatementPdf(c.id, from, to, await moneyBalance(c.id)), 'application/pdf', name + ' statement ' + from + ' to ' + to + '.pdf')
    const rows = await moneyRows(c.id, from, to)
    if (f === 'csv') return file(moneyCsv(rows), 'text/csv; charset=utf-8', name + ' transactions ' + from + ' to ' + to + '.csv')
    if (f === 'qbo') { const acct = (await accountDetails(c.id, c.country)).find((d) => d.label === 'Account number')?.value ?? c.id; return file(moneyQbo(rows, from, to, acct), 'application/vnd.intu.qbo', name + ' ' + from + ' to ' + to + '.qbo') }
    throw apiError('invalid', 'Unknown format.')
  })
})
