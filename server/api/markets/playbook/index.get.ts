// The desk's playbook: the rules in force (with who last changed them), the defaults, earlier versions, and each
// account with the risk level and target mix it trades under.
import { DEFAULT_RULES, normalizeRules } from '~/shared/trading'
export default defineEventHandler(async (event) => {
  await requireMarkets(event)
  const info = await marketRulesInfo()
  const history = (await db().query<{ id: string; created_at: string; by: string | null; note: string | null }>(
    'SELECT r.id, r.created_at, pp.full_name AS by, r.note FROM markets.rules r LEFT JOIN core.users u ON u.id = r.created_by LEFT JOIN core.people pp ON pp.id = u.person_id ORDER BY r.created_at DESC LIMIT 30')).rows
  const accounts = (await marketAccounts()).map((a) => ({ id: a.id, name: a.name, owner: a.owner, owner_type: a.owner_type, kind: a.kind, risk: a.risk_level, model: a.model, broker: brokerName(a) }))
  const names = new Map((await db().query<{ symbol: string; name: string }>('SELECT symbol, name FROM markets.instruments WHERE symbol = ANY($1)', [info.rules.etf.core.map((c) => c.symbol)])).rows.map((r) => [r.symbol, r.name]))
  return { rules: info.rules, defaults: normalizeRules(DEFAULT_RULES), version: info.version, history, accounts, etf_names: Object.fromEntries(names) }
})
