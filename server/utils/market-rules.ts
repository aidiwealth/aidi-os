// The desk's playbook (Public markets → Playbook): the rules that turn values into signals and trades, the ETF list
// that fills each account's ETF target, pre-IPO thresholds, and the themes and house view the AI reads. Each change is
// a new version (never edited); the latest applies. Kept for 30 seconds per workspace so a busy page reads it once.
import { normalizeRules, DEFAULT_RULES, type MarketRules } from '~/shared/trading'

const cache = new Map<string, { at: number; rules: MarketRules; version: { id: string; at: string; by: string | null; note: string | null } | null }>()
export async function marketRulesInfo() {
  const org = (await currentOrg())?.id ?? ''
  const hit = cache.get(org)
  if (hit && Date.now() - hit.at < 30_000) return hit
  const r = (await db().query<{ id: string; rules: unknown; created_at: string; by: string | null; note: string | null }>(
    'SELECT r.id, r.rules, r.created_at, pp.full_name AS by, r.note FROM markets.rules r LEFT JOIN core.users u ON u.id = r.created_by LEFT JOIN core.people pp ON pp.id = u.person_id ORDER BY r.created_at DESC LIMIT 1').catch(() => ({ rows: [] }))).rows[0]
  const out = { at: Date.now(), rules: r ? normalizeRules(r.rules) : normalizeRules(DEFAULT_RULES), version: r ? { id: r.id, at: r.created_at, by: r.by, note: r.note } : null }
  cache.set(org, out)
  return out
}
export const marketRules = async () => (await marketRulesInfo()).rules
export async function saveMarketRules(rules: MarketRules, userId: string, note: string | null) {
  const id = (await db().query<{ id: string }>('INSERT INTO markets.rules (rules, note, created_by) VALUES ($1, $2, $3) RETURNING id', [JSON.stringify(rules), note, userId])).rows[0]!.id
  cache.delete((await currentOrg())?.id ?? '')
  return id
}
