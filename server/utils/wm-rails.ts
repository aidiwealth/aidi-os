// Provider clients. Every call is blocked unless the provider is switched on for the client's country in Wealth
// settings and its keys are set.
const rc = () => useRuntimeConfig() as unknown as Record<string, string>
export const alpacaReady = () => !!(rc().alpacaClientId && rc().alpacaClientSecret)
export const bushaReady = () => !!rc().bushaApiKey
async function call<T>(name: string, url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) })
  const text = await res.text(); let j: any = {}; try { j = text ? JSON.parse(text) : {} } catch { j = { message: text.slice(0, 200) } }
  if (!res.ok) throw apiError(name.toLowerCase() + '_error', name + ': ' + (j.message ?? j.errors?.[0]?.detail ?? j.error ?? ('HTTP ' + res.status)), 502)
  return j as T
}
// Alpaca Broker API (US). Client-credentials sign-in: the Client ID and Secret are exchanged for a 15-minute token,
// reused until it expires. Base URL: NUXT_ALPACA_BASE_URL (https://broker-api.sandbox.alpaca.markets for testing).
let alpacaToken: { token: string; exp: number } | null = null
const alpacaBase = () => (rc().alpacaBaseUrl || 'https://broker-api.sandbox.alpaca.markets').replace(/\/$/, '')
async function alpacaAuth(): Promise<string> {
  if (alpacaToken && alpacaToken.exp > Date.now() + 30_000) return alpacaToken.token
  const authx = alpacaBase().includes('sandbox') ? 'https://authx.sandbox.alpaca.markets' : 'https://authx.alpaca.markets'
  const res = await fetch(authx + '/v1/oauth2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: rc().alpacaClientId, client_secret: rc().alpacaClientSecret }), signal: AbortSignal.timeout(15000) })
  const j = await res.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error_description?: string; message?: string }
  if (!res.ok || !j.access_token) throw apiError('alpaca_error', 'Alpaca sign-in failed: ' + (j.error_description ?? j.message ?? 'HTTP ' + res.status), 502)
  alpacaToken = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 900) * 1000 }
  return j.access_token
}
export async function alpaca<T = any>(path: string, method = 'GET', body?: unknown) {
  return call<T>('Alpaca', alpacaBase() + path, { method, headers: { authorization: 'Bearer ' + await alpacaAuth(), 'content-type': 'application/json', accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined })
}
// Alpaca market data (prices for the market strip and, later, Public Markets), with the same sign-in.
export async function alpacaData<T = any>(path: string) {
  const base = alpacaBase().includes('sandbox') ? 'https://data.sandbox.alpaca.markets' : 'https://data.alpaca.markets'
  return call<T>('Alpaca', base + path, { method: 'GET', headers: { authorization: 'Bearer ' + await alpacaAuth(), accept: 'application/json' } })
}
// Busha (Nigeria crypto): quotes and trades on the firm's Busha business account.
// Address: NUXT_BUSHA_BASE_URL, else the sandbox when NUXT_BUSHA_ENV=sandbox, else live (api.busha.io). Key: with
// NUXT_BUSHA_SECRET_KEY set, the bearer token is base64("key:secret") as Busha's docs describe; else the key as given.
export function bushaToken() { const k = rc().bushaApiKey ?? '', s = rc().bushaSecretKey ?? ''; return s ? Buffer.from(k + ':' + s).toString('base64') : k }
export function busha<T = any>(path: string, method = 'GET', body?: unknown) {
  const base = rc().bushaBaseUrl || (rc().bushaEnv === 'sandbox' ? 'https://api.sandbox.busha.so' : 'https://api.busha.io')
  return call<T>('Busha', base.replace(/\/$/, '') + path, { method, headers: { authorization: 'Bearer ' + bushaToken(), 'content-type': 'application/json', accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined })
}
export async function railsFor(clientId: string) {
  const c = (await db().query<{ id: string; name: string; country: 'US' | 'NG'; model: string; email: string | null; phone: string | null; contact_name: string | null; bvn_enc: string | null; kyc_detail: Record<string, unknown>; flags: Record<string, unknown> | null; finvry_org_id: string | null; is_test: boolean; provider_override: string | null; usd_payout_provider: string | null }>('SELECT id, name, country, model, email, phone, contact_name, bvn_enc, kyc_detail, flags, finvry_org_id, is_test, provider_override, usd_payout_provider FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  if (!c) throw apiError('not_found', 'Not found', 404)
  const cfg = (await wmSettings())[c.country]
  // Money providers. Each country has a default provider and a backup; a client can be moved to the backup by an
  // admin (provider_override). A provider that is switched off, or has no keys, serves nobody.
  //   US (Aidi holds none of it): BitGo Crypto-as-a-Service (default) or Bridge, each in the customer's own name.
  //   Nigeria (Aidi Technology Limited): Busha (default; collects, converts, pays out) or Nomba (a naira account of
  //   the customer's own, converted through Busha). Stablecoins are held in BitGo vaults.
  // Aidi Business companies follow the business switches; per-account overrides count only on internal test accounts.
  const biz = !!c.finvry_org_id, bf = bizFlags(cfg as unknown as Record<string, unknown>, c.is_test ? c.flags : null)
  const nairaOk = !biz || bf.naira_conversion
  const want = c.provider_override || (c.country === 'US' ? cfg.money_default ?? 'bitgo' : cfg.naira_default ?? 'busha')
  const provider = c.country === 'US'
    ? (want === 'bridge' && !!cfg.bridge && bridgeReady() ? 'bridge' : want === 'bitgo' && !!cfg.bitgo_caas && caasReady() ? 'bitgo' : null)
    : (want === 'nomba' && !!cfg.nomba && nombaReady() ? 'nomba' : want === 'busha' && !!cfg.busha_rails && bushaReady() ? 'busha' : null)
  const usOn = c.country === 'US' && !!provider && (!biz || bf.usd_account)
  const ngVaults = c.country === 'NG' && !!cfg.stable && bitgoReady()
  // Nigeria: US dollar payouts to US banks from USDC (ng-usd.ts): Bridge by default, Juicyway as backup.
  const ngc = cfg as unknown as { usd_payouts?: boolean; usd_payout_default?: string; juicyway?: boolean }
  const usdWant = c.usd_payout_provider || ngc.usd_payout_default || 'bridge'
  const usdOut = ngVaults && !!ngc.usd_payouts ? (usdWant === 'juicyway' ? (ngc.juicyway && juicywayReady() ? 'juicyway' as const : null) : (bridgeReady() ? 'bridge' as const : null)) : null
  return { c, cfg, biz, bf, provider, usdOut, usdt: c.country === 'NG' && (!biz || bf.usdt_balances), alpaca: c.country === 'US' && cfg.alpaca && alpacaReady(), busha: c.country === 'NG' && cfg.busha && bushaReady(), savings: cfg.savings && c.model === 'self_directed',
    bridge: usOn && provider === 'bridge', caas: usOn && provider === 'bitgo',
    stable: c.country === 'US' ? usOn : ngVaults,
    bushaRails: ngVaults && nairaOk && provider === 'busha',
    // A Nomba client: their own naira account (deposits, withdrawals) and Convert, which pays Busha from Nomba.
    wallet: c.country === 'NG' && nairaOk && provider === 'nomba',
    convert: ngVaults && nairaOk && provider === 'nomba' && bushaReady() }
}
export async function providerRow(clientId: string, provider: string) { return (await db().query<{ id: string; external_id: string | null; status: string | null; detail: Record<string, any> }>('SELECT id, external_id, status, detail FROM wm.provider_accounts WHERE client_id = $1 AND provider = $2', [clientId, provider])).rows[0] ?? null }
export async function saveProvider(clientId: string, provider: string, externalId: string | null, status: string | null, detail: Record<string, unknown>) {
  await db().query('INSERT INTO wm.provider_accounts (client_id, provider, external_id, status, detail) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (client_id, provider) DO UPDATE SET external_id = coalesce(EXCLUDED.external_id, wm.provider_accounts.external_id), status = coalesce(EXCLUDED.status, wm.provider_accounts.status), detail = wm.provider_accounts.detail || EXCLUDED.detail, updated_at = now()', [clientId, provider, externalId, status, JSON.stringify(detail)])
}
// With USDT balances off, every stablecoin is shown and moved as USDC.
function usdtOff<T extends { networks: { asset: string }[]; balances: Record<string, number> }>(v: T, usdt: boolean): T {
  if (usdt) return v
  const { USDT: _u, ...balances } = v.balances
  return { ...v, networks: v.networks.filter((n) => n.asset !== 'USDT'), balances }
}
// Everything the investing screens show for a client.
export async function investView(clientId: string) {
  const r = await railsFor(clientId)
  const out: Record<string, any> = { disclosure: String((r.cfg as { disclosure?: string }).disclosure ?? '').trim() || null, country: r.c.country, provider: r.provider, enabled: { alpaca: r.alpaca, wallet: r.wallet, busha: r.busha, savings: r.savings, stable: r.stable || r.convert }, switched: { alpaca: r.c.country === 'US' && r.cfg.alpaca, busha: r.c.country === 'NG' && r.cfg.busha } }
  if (r.alpaca) {
    const a = await providerRow(clientId, 'alpaca')
    out.alpaca = { account: a }
    if (a?.external_id) {
      try {
        const acct = await alpaca(`/v1/accounts/${a.external_id}`); if (acct.status && acct.status !== a.status) await saveProvider(clientId, 'alpaca', null, acct.status, {})
        out.alpaca.status = acct.status
        // Together, not one after another: five calls to Alpaca were most of this view's wait.
        const [trading, positions, orders, banks, transfers] = await Promise.all([
          alpaca(`/v1/trading/accounts/${a.external_id}/account`), alpaca(`/v1/trading/accounts/${a.external_id}/positions`),
          alpaca(`/v1/trading/accounts/${a.external_id}/orders?status=all&limit=20`), alpaca(`/v1/accounts/${a.external_id}/ach_relationships`),
          alpaca(`/v1/accounts/${a.external_id}/transfers?limit=10`)])
        Object.assign(out.alpaca, { trading, positions, orders, banks, transfers })
      } catch (err) { out.alpaca.error = (err as { data?: { error?: { message?: string } }; message?: string }).data?.error?.message ?? (err as Error).message }
    }
  }
  if (r.bushaRails) await bushaCheck(clientId).catch(() => null)
  if (r.stable || r.convert) out.stable = { ...usdtOff(await stableView(clientId) as { networks: { asset: string }[]; balances: Record<string, number> }, r.usdt), convert: r.convert, deposits: r.stable, hold_hours: Number((r.cfg as { stable_hold_hours?: number }).stable_hold_hours ?? 48), daily: Number((r.cfg as { stable_daily?: number }).stable_daily ?? 0) }
  // Nomba clients: their own naira account number and naira balance (Aidi Technology Limited's Nomba account).
  if (r.wallet) {
    const va = (await db().query<{ status: string; account: Record<string, any> }>("SELECT status, account FROM wm.virtual_accounts WHERE client_id = $1 AND currency = 'NGN' AND provider = 'nomba'", [clientId])).rows[0] ?? null
    const txns = (await db().query("SELECT id, currency, kind, amount::float AS amount, status, reference, detail, created_at FROM wm.wallet_txns WHERE client_id = $1 AND currency = 'NGN' ORDER BY created_at DESC LIMIT 30", [clientId])).rows
    out.wallet = { account: va, balance: await walletAvailable(clientId, 'NGN'), txns }
  }
  if (r.busha) out.busha = { account: await providerRow(clientId, 'busha') }
  // Nigerian customers only: US customers fund their trading account from their own bank; no money passes through Aidi.
  if (r.c.country === 'NG') out.trade = await tradeFundView(clientId, r.cfg as { trade_fund?: boolean; trade_fund_fee?: number; trade_fund_auto?: number }, r.alpaca)
  if (r.bridge) out.bridge = await bridgeView(clientId)
  if (r.caas) out.caas = await caasRefresh(clientId).catch(() => caasView(clientId))
  if (r.bushaRails) out.ng = await bushaRailsView(clientId)
  if (r.savings || (await db().query('SELECT 1 FROM wm.savings_plans WHERE client_id = $1', [clientId])).rowCount) out.savings = await savingsView(clientId)
  return out
}
export async function savingsView(clientId: string) {
  const plans = (await db().query<{ id: string; name: string; currency: string; rate: string; target: string | null; monthly: string | null; provider: string; vendor: string | null; started_on: string; matures_on: string | null; status: string; certificate_doc_id: string | null }>(
    "SELECT id, name, currency, rate::text, target::text, monthly::text, provider, vendor, to_char(started_on, 'YYYY-MM-DD') AS started_on, to_char(matures_on, 'YYYY-MM-DD') AS matures_on, status, certificate_doc_id FROM wm.savings_plans WHERE client_id = $1 ORDER BY created_at", [clientId])).rows
  const out = []
  for (const p of plans) {
    const t = (await db().query<{ id: string; kind: string; amount: string; status: string; txn_date: string; note: string | null }>("SELECT id, kind, amount::text, status, to_char(txn_date, 'YYYY-MM-DD') AS txn_date, note FROM wm.savings_txns WHERE plan_id = $1 ORDER BY txn_date DESC, created_at DESC LIMIT 100", [p.id])).rows
    const conf = t.filter((x) => x.status === 'confirmed'), sum = (k: string) => conf.filter((x) => x.kind === k).reduce((a, x) => a + Number(x.amount), 0)
    out.push({ ...p, rate: Number(p.rate), target: p.target ? Number(p.target) : null, monthly: p.monthly ? Number(p.monthly) : null, balance: Math.round((sum('deposit') + sum('interest') - sum('withdrawal')) * 100) / 100, interest: Math.round(sum('interest') * 100) / 100, txns: t.map((x) => ({ ...x, amount: Number(x.amount) })) })
  }
  return out
}
// Monthly interest on each active plan: balance × rate ÷ 12, once per month.
export async function accrueInterest(period: string) {
  const plans = (await asPlatform(() => db().query<{ id: string; organization_id: string; rate: string }>("SELECT id, organization_id, rate::text FROM wm.savings_plans WHERE status = 'active'"))).rows
  let n = 0
  for (const p of plans) {
    const bal = Number((await asPlatform(() => db().query<{ b: string }>("SELECT coalesce(sum(CASE WHEN kind = 'withdrawal' THEN -amount ELSE amount END), 0)::text AS b FROM wm.savings_txns WHERE plan_id = $1 AND status = 'confirmed'", [p.id]))).rows[0]?.b ?? 0)
    const amt = Math.round(bal * Number(p.rate) / 100 / 12 * 100) / 100
    if (amt > 0) { const r = await asPlatform(() => db().query("INSERT INTO wm.savings_txns (organization_id, plan_id, kind, amount, period, note) VALUES ($1,$2,'interest',$3,$4,'Monthly interest') ON CONFLICT DO NOTHING", [p.organization_id, p.id, amt, period])); n += r.rowCount ?? 0 }
  }
  return n
}
