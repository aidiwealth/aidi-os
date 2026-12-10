// Investments & AUM ← Bank & cash: one "Cash at bank" line per company, worth what Banking shows for it today, in USD.
// That is its live bank accounts (Plaid; cards and loans left out), the latest balance of each account that comes in by
// uploaded statement or linked sheet, and Aidi OS Bank & cash accounts' latest statements. Brokerage accounts uploaded
// in Bank & cash get a line of their own (cash plus holdings). Lines are keyed bank:<kind>:<company> and updated in
// place, so a company with no bank money left shows $0 rather than vanishing. Family office workspaces only.
import { isDebt } from '~/shared/bank'

const last = new Map<string, number>()
export async function syncBankCash(force = false): Promise<number> {
  const org = await currentOrg()
  if (!org || org.kind === 'company') return 0
  if (!force && Date.now() - (last.get(org.id) ?? 0) < 5 * 60e3) return 0
  last.set(org.id, Date.now())
  const companies = (await db().query<CustEntity>("SELECT id, name, currency, false AS main, hidden FROM core.entities WHERE status <> 'closed' ORDER BY name")).rows
  if (!companies.length) return 0
  const main = await bankHomeEntityId(), rate = await rateTo('USD')
  const cash = new Map<string, { v: number; n: number; at: string | null }>(), broker = new Map<string, { v: number; n: number; at: string | null }>()
  const add = (m: typeof cash, e: string, v: number, at: string | null) => { const x = m.get(e) ?? { v: 0, n: 0, at: null }; x.v += v; x.n++; if (at && (!x.at || at > x.at)) x.at = at; m.set(e, x) }
  // Live bank accounts (Plaid), not cards, loans or investment accounts.
  for (const a of (await db().query<{ type: string | null; subtype: string | null; currency: string; current: string | null; at: string; entity_id: string | null }>(
    "SELECT a.type, a.subtype, a.currency, a.current::text, a.updated_at::date::text AS at, coalesce(a.entity_id, i.entity_id) AS entity_id FROM banking.plaid_accounts a JOIN banking.plaid_items i ON i.id = a.item_id WHERE i.wm_client_id IS NULL")).rows) {
    if (a.current === null || isDebt(a) || a.type === 'investment' || a.type === 'brokerage') continue
    const k = await rate(a.currency); if (!Number.isFinite(k) || !k) continue
    add(cash, a.entity_id ?? main ?? '', Number(a.current) * k, a.at)
  }
  // Accounts that come in by uploaded statement or linked sheet (bank and brokerage).
  const up = await uploadedAccounts({ group: true, entity: null, name: org.name, currency: 'USD', main: false, companies })
  for (const a of up.accounts) {
    if (!a.balance) continue
    const k = await rate(a.currency); if (!Number.isFinite(k) || !k) continue
    add(a.kind === 'brokerage' ? broker : cash, a.entity_id ?? main ?? '', a.balance * k, a.as_of)
  }
  // Aidi OS Bank & cash accounts: each one's latest statement (live-feed accounts are counted above).
  for (const r of (await db().query<{ entity_id: string; currency: string; closing: string; at: string }>(
    `SELECT DISTINCT ON (a.id) a.entity_id, a.currency, s.closing_balance::text AS closing, s.period_end::text AS at
       FROM banking.accounts a JOIN banking.statements s ON s.account_id = a.id WHERE a.active AND a.plaid_account_id IS NULL ORDER BY a.id, s.period_end DESC, s.created_at DESC`).catch(() => ({ rows: [] }))).rows) {
    const k = await rate(r.currency); if (!Number.isFinite(k) || !k) continue
    add(cash, r.entity_id, Number(r.closing) * k, r.at)
  }
  const names = new Map(companies.map((c) => [c.id, c.name]))
  const put = async (kind: 'cash' | 'brokerage', e: string, x: { v: number; n: number; at: string | null }) => {
    const key = 'bank:' + kind + ':' + e, name = (kind === 'cash' ? 'Cash at bank · ' : 'Brokerage (Bank & cash) · ') + (names.get(e) ?? 'Company')
    const meta = { source: 'banking', valuation: 'banking', accounts: x.n }
    const have = (await db().query<{ id: string }>('SELECT id FROM wealth.holdings WHERE import_key = $1', [key])).rows[0]
    if (have) await db().query("UPDATE wealth.holdings SET name = $2, current_value = $3, cost = $3, as_of = coalesce($4::date, current_date), status = 'active', meta = meta || $5::jsonb, updated_at = now() WHERE id = $1", [have.id, name, Math.round(x.v * 100) / 100, x.at, JSON.stringify(meta)])
    else await db().query("INSERT INTO wealth.holdings (entity_id, section, category, name, platform, currency, cost, current_value, status, as_of, notes, meta, in_nav, in_aum, import_key) VALUES ($1,'family',$2,$3,'Bank & cash','USD',$4,$4,'active',coalesce($5::date, current_date),$6,$7,true,false,$8)",
      [e, kind === 'cash' ? 'cash' : 'public_securities', name, Math.round(x.v * 100) / 100, x.at, 'From Bank & cash: updated by itself from connected banks and uploaded statements.', JSON.stringify(meta), key])
  }
  let n = 0
  for (const [e, x] of cash) if (names.has(e)) { await put('cash', e, x); n++ }
  for (const [e, x] of broker) if (names.has(e)) { await put('brokerage', e, x); n++ }
  // Companies whose bank money is gone: their line goes to $0.
  await db().query("UPDATE wealth.holdings SET current_value = 0, cost = 0, as_of = current_date, updated_at = now() WHERE import_key LIKE 'bank:%' AND NOT (import_key = ANY($1)) AND current_value <> 0",
    [[...[...cash.keys()].map((e) => 'bank:cash:' + e), ...[...broker.keys()].map((e) => 'bank:brokerage:' + e)]])
  return n
}
