import { isDebt } from '~/shared/bank'
import { riskConfigOf, riskFit, type RiskConfig } from '~/shared/risk'
// Aidi Wealth inside Aidi OS: settings per country, client summaries, fee schedules, KYC providers.
import { randomBytes } from 'node:crypto'
export interface WmCountry { accred_ask?: boolean; accred_enforce?: boolean; accred_assets?: number; accred_income?: number; accred_joint?: number; house_min?: number; accred_months?: number; bridge_chain?: string; fund_offers?: boolean; usd_account?: boolean; ng_company_track?: boolean; naira_conversion?: boolean; usdt_balances?: boolean; rate_display?: boolean; wealth_invite?: boolean; money_default?: 'bitgo' | 'bridge'; naira_default?: 'busha' | 'nomba'; bitgo_caas?: boolean; disclosure?: string; advice: boolean; managed: boolean; advisor: boolean; self_directed: boolean; savings: boolean; alpaca: boolean; busha: boolean; nomba?: boolean; nomba_auto?: number; stable?: boolean; stable_hold_hours?: number; stable_daily?: number; client_ai?: boolean; trade_fund?: boolean; busha_rails?: boolean; finvry_money?: boolean; money_addon?: number; money_fee_pct?: number; treasury?: boolean; treasury_rates?: Record<string, number>; treasury_min?: number; treasury_early?: 'earned' | 'none'; trade_fund_fee?: number; trade_fund_auto?: number; bridge?: boolean; plaid: boolean; savings_provider: string; savings_vendor: string; savings_rate: number; subscription: number; currency: string }
export interface WmConfig { US: WmCountry; NG: WmCountry; advisory_tiers: { upto: number | null; pct: number }[]; gold_usd_oz: number | null; silver_usd_oz: number | null; spot_as_of: string | null }
// Asset types this client does not want (see shared/wm-assets.ts).
export async function assetsOff(clientId: string): Promise<Set<string>> {
  return new Set((await db().query<{ a: string[] | null }>('SELECT assets_off AS a FROM wm.clients WHERE id = $1', [clientId])).rows[0]?.a ?? [])
}
export async function assertAssetOn(clientId: string, key: string) {
  if ((await assetsOff(clientId)).has(key)) throw apiError('asset_off', 'This isn\'t part of your plan. Ask your adviser if you would like it switched on.', 403)
}
// The compliance switch for advice: when it is on for a client's country, Public markets proposes trades and pre-IPO
// allocations for that client's accounts and the team can approve them. Off, client accounts are tracked only.
export async function clientAdviceOn(clientId: string | null): Promise<boolean> {
  if (!clientId) return false
  const c = (await db().query<{ country: 'US' | 'NG' }>('SELECT country FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  return !!c && !!(await wmSettings())[c.country].advice
}
export async function wmSettings(): Promise<WmConfig> {
  const s = (((await currentOrg())?.settings ?? {}) as Record<string, unknown>).wm_config as Partial<WmConfig> | undefined
  const d = wmDefaults()
  return { ...d, ...(s ?? {}), US: { ...d.US, ...(s?.US ?? {}) }, NG: { ...d.NG, ...(s?.NG ?? {}) }, advisory_tiers: s?.advisory_tiers?.length ? s.advisory_tiers : d.advisory_tiers }
}
// Tiered advisory fee: each slice of assets is charged at its tier's rate (1% stepping down to 0.5%).
export function advisoryFee(aumUsd: number, tiers: { upto: number | null; pct: number }[]): number {
  let left = aumUsd, prev = 0, fee = 0
  for (const t of tiers) { const cap = t.upto == null ? Infinity : t.upto; const slice = Math.max(0, Math.min(left, cap - prev)); fee += slice * t.pct / 100; left -= slice; prev = cap; if (left <= 0) break }
  return Math.round(fee * 100) / 100
}
export const wmEntityFor = async (country: 'US' | 'NG') => (await db().query<{ id: string }>("SELECT id FROM core.entities WHERE regexp_replace(lower(name), '[^a-z0-9]', '', 'g') = $1 LIMIT 1", [country === 'US' ? 'aidiwealthllc' : 'aiditechnologylimited'])).rows[0]?.id ?? null
export const newToken = () => randomBytes(24).toString('base64url')
// Risk ratings for asset classes and the limits for each client risk level (Wealth management → Settings).
export async function riskConfig(): Promise<RiskConfig> { return riskConfigOf((((await currentOrg())?.settings ?? {}) as Record<string, unknown>).wm_risk) }
export async function wmClientOfUser(userId: string): Promise<string | null> { return (await db().query<{ id: string }>('SELECT id FROM wm.clients WHERE user_id = $1 LIMIT 1', [userId])).rows[0]?.id ?? null }
const CLASS: Record<string, string> = { public_securities: 'Stocks & ETFs', crypto: 'Crypto', precious_metals: 'Gold & metals', bonds: 'Bonds & fixed income', cash: 'Cash & savings', real_estate: 'Real estate', fund: 'Funds', retirement: 'Retirement', private_stake: 'Private', venture: 'Private', secondaries: 'Secondaries', other: 'Other', liability: 'Liabilities' }
// Everything a client holds, in USD: holdings, external accounts and linked bank balances.
export async function clientSummary(clientId: string) {
  const usd = async (v: number, c: string) => (c === 'USD' ? v : v * ((await fxRate(c, 'USD')) ?? 0))
  const holdings = (await db().query<{ id: string; category: string; name: string; platform: string | null; currency: string; cost: string | null; current_value: string | null; as_of: string | null; meta: Record<string, unknown>; status: string; notes: string | null; live: boolean }>(
    "SELECT id, category, name, platform, currency, cost::text, current_value::text, to_char(as_of, 'YYYY-MM-DD') AS as_of, meta, status, notes, (coalesce(import_key, '') LIKE 'mkt:%' OR (meta->>'valuation' = 'spot' AND meta ? 'ounces')) AS live FROM wealth.holdings WHERE wm_client_id = $1 AND status NOT IN ('sold','written_off') ORDER BY category, name", [clientId])).rows
  const accounts = (await db().query<{ id: string; provider: string; institution: string; kind: string; name: string | null; currency: string; balance: string; cash_part: string | null; as_of: string; managed_by: string | null }>(
    "SELECT id, provider, institution, kind, name, currency, balance::text, cash_part::text, to_char(as_of, 'YYYY-MM-DD') AS as_of, managed_by FROM wm.accounts WHERE client_id = $1 ORDER BY institution", [clientId])).rows
  const banks = (await db().query<{ id: string; name: string; mask: string | null; type: string | null; subtype: string | null; currency: string; current: string | null; institution: string | null; updated_at: string }>(
    "SELECT a.id, a.name, a.mask, a.type, a.subtype, a.currency, a.current::text, i.institution, a.updated_at FROM banking.plaid_accounts a JOIN banking.plaid_items i ON i.id = a.item_id WHERE i.wm_client_id = $1 ORDER BY i.institution, a.name", [clientId])).rows
  // The family's own account (the house client): its company's bank accounts and the brokerages connected for it or the
  // company, shown on the accounts page. Their money already counts through Investments & AUM, so not added again here.
  const own = (await db().query<{ entity_id: string | null; house: boolean }>('SELECT entity_id, house FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  const linkedBanks = own?.house && own.entity_id ? (await db().query<{ id: string; name: string; mask: string | null; type: string | null; subtype: string | null; currency: string; current: string | null; institution: string | null; updated_at: string }>(
    "SELECT a.id, a.name, a.mask, a.type, a.subtype, a.currency, a.current::text, i.institution, a.updated_at FROM banking.plaid_accounts a JOIN banking.plaid_items i ON i.id = a.item_id WHERE i.wm_client_id IS NULL AND coalesce(a.entity_id, i.entity_id) = $1 AND coalesce(a.type, '') NOT IN ('investment', 'brokerage') ORDER BY i.institution, a.name", [own.entity_id]).catch(() => ({ rows: [] }))).rows : []
  const brokerages = (await db().query<{ id: string; institution: string | null; status: string; error: string | null; last_sync: string | null; accounts: Record<string, unknown>[] }>(
    'SELECT id, institution, status, error, last_sync, accounts FROM wealth.brokerage_links WHERE wm_client_id = $1 OR ($3 AND $2::uuid IS NOT NULL AND entity_id = $2) ORDER BY institution', [clientId, own?.entity_id ?? null, !!own?.house]).catch(() => ({ rows: [] }))).rows
  let invested = 0, cost = 0, cash = 0; const byClass: Record<string, number> = {}; const byPlatform: Record<string, number> = {}
  const rv: { name: string; category: string; value: number; rating?: number | null }[] = []
  for (const h of holdings) { const v = await usd(Number(h.current_value ?? h.cost ?? 0), h.currency); rv.push({ name: h.name, category: h.category, value: v, rating: Number(h.meta?.risk_rating) || null }); const c = await usd(Number(h.cost ?? 0), h.currency); const k = CLASS[h.category] ?? 'Other'; if (h.category === 'liability') { byClass[k] = (byClass[k] ?? 0) - v; continue } if (h.category === 'cash') cash += v; else { invested += v; cost += c } byClass[k] = (byClass[k] ?? 0) + v; const pl = h.platform || 'Held directly'; byPlatform[pl] = (byPlatform[pl] ?? 0) + v }
  for (const a of accounts) { const v = await usd(Number(a.balance), a.currency); rv.push({ name: a.institution + (a.name ? ' · ' + a.name : ''), category: a.kind === 'bank' || a.kind === 'savings' ? 'cash' : a.kind === 'crypto' ? 'crypto' : 'public_securities', value: v }); if (a.kind === 'bank' || a.kind === 'savings') { cash += v; byClass['Cash & savings'] = (byClass['Cash & savings'] ?? 0) + v } else { invested += v; byClass[a.kind === 'crypto' ? 'Crypto' : 'Stocks & ETFs'] = (byClass[a.kind === 'crypto' ? 'Crypto' : 'Stocks & ETFs'] ?? 0) + v } byPlatform[a.institution] = (byPlatform[a.institution] ?? 0) + v }
  for (const b of banks) if (b.current != null && !isDebt(b)) { const v = await usd(Number(b.current), b.currency); cash += v; byPlatform[b.institution ?? 'Bank'] = (byPlatform[b.institution ?? 'Bank'] ?? 0) + v }
  const sav = (await db().query<{ name: string; currency: string; bal: string }>("SELECT p.name, p.currency, coalesce(sum(CASE WHEN t.kind = 'withdrawal' THEN -t.amount ELSE t.amount END) FILTER (WHERE t.status = 'confirmed'), 0)::text AS bal FROM wm.savings_plans p LEFT JOIN wm.savings_txns t ON t.plan_id = p.id WHERE p.client_id = $1 AND p.status = 'active' GROUP BY p.id", [clientId]).catch(() => ({ rows: [] as { name: string; currency: string; bal: string }[] }))).rows
  for (const sp of sav) { const v = await usd(Number(sp.bal), sp.currency); if (v > 0) { cash += v; byClass['Cash & savings'] = (byClass['Cash & savings'] ?? 0) + v; byPlatform['Savings: ' + sp.name] = (byPlatform['Savings: ' + sp.name] ?? 0) + v } }
  const wal = (await db().query<{ currency: string; bal: string }>("SELECT currency, coalesce(sum(CASE WHEN kind IN ('withdrawal','fee') THEN -amount ELSE amount END), 0)::text AS bal FROM wm.wallet_txns WHERE client_id = $1 AND status = 'confirmed' GROUP BY currency", [clientId]).catch(() => ({ rows: [] as { currency: string; bal: string }[] }))).rows
  for (const wl of wal) { const v = await usd(Number(wl.bal), wl.currency); if (v > 0) { cash += v; byClass['Cash & savings'] = (byClass['Cash & savings'] ?? 0) + v; byPlatform['Wallet (' + wl.currency + ')'] = (byPlatform['Wallet (' + wl.currency + ')'] ?? 0) + v } }
  const liabilities = -(byClass['Liabilities'] ?? 0)
  const lvl = (await db().query<{ risk_profile: string | null }>('SELECT risk_profile FROM wm.clients WHERE id = $1', [clientId])).rows[0]?.risk_profile ?? null
  const risk = riskFit(lvl, rv, await riskConfig())
  const r = (x: number) => Math.round(x * 100) / 100
  await db().query('INSERT INTO wm.snapshots (organization_id, client_id, as_of, net_worth, invested, cash) SELECT organization_id, id, current_date, $2, $3, $4 FROM wm.clients WHERE id = $1 ON CONFLICT (client_id, as_of) DO UPDATE SET net_worth = EXCLUDED.net_worth, invested = EXCLUDED.invested, cash = EXCLUDED.cash', [clientId, r(invested + cash - liabilities), r(invested), r(cash)]).catch(() => {})
  // Net worth at each month end (the last snapshot in each month), for the value-over-time chart.
  const history = (await db().query<{ m: string; v: string }>("SELECT to_char(date_trunc('month', as_of), 'YYYY-MM') AS m, net_worth::text AS v FROM (SELECT DISTINCT ON (date_trunc('month', as_of)) as_of, net_worth FROM wm.snapshots WHERE client_id = $1 AND as_of > current_date - 730 ORDER BY date_trunc('month', as_of), as_of DESC) x ORDER BY 1", [clientId]).catch(() => ({ rows: [] as { m: string; v: string }[] }))).rows.map((x) => ({ m: x.m, v: Math.round(Number(x.v)) }))
  // Each day's value for the last year, for the 1M, 3M and 1Y views of the Overview chart.
  const daily = (await db().query<{ d: string; v: string }>("SELECT to_char(as_of, 'YYYY-MM-DD') AS d, net_worth::text AS v FROM wm.snapshots WHERE client_id = $1 AND as_of > current_date - 366 ORDER BY as_of", [clientId]).catch(() => ({ rows: [] as { d: string; v: string }[] }))).rows.map((x) => ({ d: x.d, v: Math.round(Number(x.v)) }))
  return { risk, holdings, accounts, banks, linked_banks: linkedBanks, brokerages, history, daily, totals: { net_worth: r(invested + cash - liabilities), invested: r(invested), cash: r(cash), cost: r(cost), gain: r(invested - cost), liabilities: r(liabilities) },
    by_class: Object.entries(byClass).filter(([k]) => k !== 'Liabilities').map(([label, value]) => ({ label, value: r(value) })).filter((x) => x.value > 0),
    by_platform: Object.entries(byPlatform).map(([label, value]) => ({ label, value: r(value) })).sort((a, b) => b.value - a.value) }
}
// Prembly IdentityPass (Nigeria): BVN validation.
export async function premblyBvn(bvn: string): Promise<{ ok: boolean; data: Record<string, unknown>; detail: string }> {
  const c = useRuntimeConfig() as unknown as Record<string, string>
  if (!c.premblyApiKey || !c.premblyAppId) throw apiError('prembly_off', 'BVN verification is not set up yet.', 503)
  const res = await fetch((c.premblyBaseUrl || 'https://api.prembly.com') + '/identitypass/verification/bvn_validation', { method: 'POST', headers: { 'x-api-key': c.premblyApiKey, 'app-id': c.premblyAppId, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ number: bvn }) })
  const j = await res.json().catch(() => ({})) as { status?: boolean; detail?: string; data?: Record<string, unknown> }
  return { ok: res.ok && j.status === true, data: j.data ?? {}, detail: j.detail ?? ('HTTP ' + res.status) }
}
// Post a received fee to the books of the wealth entity (Aidi Wealth LLC for US, Aidi Technology Limited for Nigeria).
export async function bookFee(feeId: string) {
  const f = (await db().query<{ kind: string; amount: string; tax_amount: string; currency: string; paid_on: string; entity_id: string | null; who: string | null; period: string | null }>(
    "SELECT f.kind, f.amount::text, f.tax_amount::text, f.currency, to_char(coalesce(f.paid_on, current_date), 'YYYY-MM-DD') AS paid_on, coalesce(f.entity_id, c.entity_id) AS entity_id, coalesce(c.name, fm.name) AS who, f.period FROM wm.fees f LEFT JOIN wm.clients c ON c.id = f.client_id LEFT JOIN wm.firms fm ON fm.id = f.firm_id WHERE f.id = $1", [feeId])).rows[0]
  if (!f) return
  await db().query('DELETE FROM finance.journal WHERE wm_fee_id = $1', [feeId])
  const acct = f.kind === 'advisory' ? 'Revenue: Advisory fees' : f.kind === 'subscription' ? 'Revenue: Subscription fees' : f.kind === 'invoice' ? 'Revenue: Wealth services' : 'Revenue: Referral fees'
  const memo = acct.replace('Revenue: ', '') + ' · ' + (f.who ?? '') + (f.period ? ' · ' + f.period : '')
  const tax = Number(f.tax_amount ?? 0), net = Math.round((Number(f.amount) - tax) * 100) / 100
  await db().query("INSERT INTO finance.journal (entity_id, entry_date, account, debit, credit, currency, memo, wm_fee_id) VALUES ($1,$2,'Cash at bank',$3,0,$4,$5,$6), ($1,$2,$7,0,$8,$4,$5,$6)", [f.entity_id, f.paid_on, f.amount, f.currency, memo, feeId, acct, net])
  if (tax > 0) await db().query("INSERT INTO finance.journal (entity_id, entry_date, account, debit, credit, currency, memo, wm_fee_id) VALUES ($1,$2,'VAT payable',0,$3,$4,$5,$6)", [f.entity_id, f.paid_on, tax, f.currency, memo, feeId])
}
