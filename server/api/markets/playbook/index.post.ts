// Save the playbook as a new version (admins and GPs). The rules are checked and filled in from the defaults; ETFs on
// the list must be ETFs we can price. Every change goes to the audit log.
import { z } from 'zod'
import { normalizeRules, rulesProblems } from '~/shared/trading'
export default defineEventHandler(async (event) => {
  const user = await requireMarkets(event)
  if (!user.roles.some((r) => r === 'admin' || r === 'gp')) throw apiError('forbidden', 'Only an admin or GP can change the playbook.', 403)
  const b = z.object({ rules: z.record(z.string(), z.unknown()), note: z.string().trim().max(500).optional().nullable() }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Invalid request.')
  const rules = normalizeRules(b.data.rules)
  rules.etf.core = rules.etf.core.map((c) => ({ ...c, symbol: c.symbol.toUpperCase() }))
  const problems = rulesProblems(rules)
  if (problems.length) throw apiError('invalid', problems[0]!)
  for (const c of rules.etf.core) {
    const i = await ensureInstrument(c.symbol).catch(() => null)
    if (!i) throw apiError('invalid', c.symbol + ' is not a symbol we can price.')
    if (i.kind !== 'etf') throw apiError('invalid', c.symbol + ' is not an ETF. The ETF list takes ETFs only.')
  }
  const strip = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]/g, '')
  rules.notes = strip(rules.notes); rules.themes = rules.themes.map(strip).filter(Boolean)
  rules.etf.core = rules.etf.core.map((c) => ({ ...c, why: strip(c.why) }))
  const id = await saveMarketRules(rules, user.userId, b.data.note ? strip(b.data.note) : null)
  await audit({ event, actorUserId: user.userId, action: 'markets.playbook_changed', objectType: 'markets_rules', objectId: id, detail: { note: b.data.note ?? null } })
  return { ok: true, id }
})
