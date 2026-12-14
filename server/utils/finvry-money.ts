// Finvry money account and treasury. A Finvry company that opens a money account becomes a business client of Aidi
// Wealth, kept in Aidi's own workspace and linked to the company's Finvry workspace (wm.clients.finvry_org_id). Its
// balances, coins, naira and US dollars use exactly the same rails as wealth clients (wm-invest.ts); Aidi Wealth LLC
// (US) and Aidi Technology Limited (Nigeria) run it. Steps: company details → business check with Bridge (US) →
// Aidi review (staff approve in Aidi OS) → open. A monthly add-on is billed to the Finvry wallet; conversions carry a
// fee; treasury holds money in fixed-rate plans.
import type { H3Event } from 'h3'

// Run work inside Aidi's own workspace (where wealth clients live), then go back to the company's.
export async function inAidi<T>(fn: () => Promise<T>): Promise<T> {
  const e = currentRequest()
  if (!e) throw new Error('inAidi outside a request')
  const prev = e.context.orgId as string | null
  e.context.orgId = await aidiOrgId()
  try { return await fn() } finally { e.context.orgId = prev }
}

export async function moneyClient(finvryOrgId: string) {
  return (await db().query<{ id: string; name: string; country: 'US' | 'NG'; status: string; kyc_status: string; created_at: string }>(
    'SELECT id, name, country, status, kyc_status, created_at FROM wm.clients WHERE finvry_org_id = $1', [finvryOrgId])).rows[0] ?? null
}

// The fee on conversions for Finvry companies (Wealth → Settings, per country). Wealth clients pay none here.
export async function moneyFeePct(clientId: string) {
  const c = (await db().query<{ country: 'US' | 'NG'; finvry_org_id: string | null }>('SELECT country, finvry_org_id FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  if (!c?.finvry_org_id) return 0
  return Number((await wmSettings())[c.country]?.money_fee_pct ?? 0)
}
// Take the fee as its own line in the balance (the coins stay in Aidi's vault as Aidi's), once per movement.
export async function moneyFee(clientId: string, currency: string, base: number, label: string, ref: string) {
  const pct = await moneyFeePct(clientId)
  const fee = Math.round(base * pct) / 100
  if (!(fee > 0)) return 0
  await db().query("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, reference, source, detail) SELECT $1,$2,'withdrawal',$3,'confirmed',$4,'fee',$5 WHERE NOT EXISTS (SELECT 1 FROM wm.wallet_txns WHERE reference = $4 AND source = 'fee')", [clientId, currency, fee, 'fee:' + ref, JSON.stringify({ fee: { pct, label } })])
  return fee
}

// Open: create the business client (once), start the business check, and add the monthly add-on to Finvry billing.
export async function moneyOpen(event: H3Event, finvryOrgId: string, user: { userId: string; email?: string | null }) {
  const org = (await asPlatform(() => db().query<{ name: string; country: string | null; currency: string | null }>("SELECT name, settings->>'country' AS country, settings->>'currency' AS currency FROM core.organizations WHERE id = $1", [finvryOrgId]))).rows[0]
  if (!org) throw apiError('not_found', 'Not found', 404)
  // Nigerian companies (naira billing or country Nigeria) get the Nigerian rails; every other company the US ones.
  const country: 'US' | 'NG' = org.currency === 'NGN' || /^\s*(nigeria|ng)\s*$/i.test(org.country ?? '') ? 'NG' : 'US'
  return inAidi(async () => {
    const cfg = (await wmSettings())[country]
    if (!cfg?.finvry_money) throw apiError('off', 'The money account is not available yet.', 400)
    let c = await moneyClient(finvryOrgId)
    if (!c) {
      await db().query("INSERT INTO wm.clients (name, kind, country, model, status, contact_name, email, finvry_org_id, tag) VALUES ($1,'business',$2,'self_directed','onboarding',$3,$4,$5,'Finvry')", [org.name, country, null, user.email ?? null, finvryOrgId])
      c = await moneyClient(finvryOrgId)
      wmAlert(c!.id, 'opened a Finvry money account (' + org.name + ')', [['Action', 'Approve in Wealth → client (Finvry money account)']])
    }
    if (country === 'US' && (await wmSettings()).US.bridge && bridgeReady()) await bridgeStart(c!.id).catch((e) => { console.error('[money] bridge start', (e as Error).message) })
    return moneyView(finvryOrgId)
  })
}

// Staff: approve, pause or close a company's money account; approving starts the monthly add-on in Finvry billing.
export async function moneyDecide(clientId: string, action: 'approve' | 'pause' | 'close') {
  const c = (await db().query<{ finvry_org_id: string | null; country: 'US' | 'NG'; name: string }>('SELECT finvry_org_id, country, name FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  if (!c?.finvry_org_id) throw apiError('invalid', 'This is not a Finvry money account.')
  const status = action === 'approve' ? 'active' : action === 'pause' ? 'paused' : 'closed'
  await db().query("UPDATE wm.clients SET status = $2, kyc_status = CASE WHEN $2 = 'active' THEN 'verified' ELSE kyc_status END WHERE id = $1", [clientId, status])
  const price = Number((await wmSettings())[c.country]?.money_addon ?? 0)
  await asPlatform(async () => {
    const sub = (await db().query<{ id: string }>("SELECT id FROM wallet.subscriptions WHERE organization_id = $1 AND kind = 'service' AND code = 'money_account' AND status <> 'cancelled'", [c.finvry_org_id])).rows[0]
    if (action === 'approve' && price > 0 && !sub) await db().query("INSERT INTO wallet.subscriptions (organization_id, kind, code, name, amount_minor, currency, interval, next_charge_at) VALUES ($1,'service','money_account','Money account',$2,$3,'month',current_date)", [c.finvry_org_id, Math.round(price * 100), c.country === 'NG' ? 'NGN' : 'USD'])
    if (action === 'close' && sub) await db().query("UPDATE wallet.subscriptions SET status = 'cancelled', updated_at = now() WHERE id = $1", [sub.id])
  })
  return { status }
}

// What Finvry shows: the opening steps, or the balances (same shape the Stablecoins view reads) plus treasury.
export async function moneyView(finvryOrgId: string) {
  const c = await moneyClient(finvryOrgId)
  const cfgAll = await wmSettings()
  const avail = { US: !!cfgAll.US.finvry_money, NG: !!cfgAll.NG.finvry_money }
  if (!c) return { open: false, available: avail, pricing: pricing(cfgAll) }
  const bridgeRow = c.country === 'US' ? await providerRow(c.id, 'bridge') : null
  const steps = [
    { k: 'details', t: 'Company details', d: 'From your Finvry profile', done: true },
    ...(c.country === 'US' ? [{ k: 'verify', t: 'Verify the company', d: bridgeRow ? (bridgeRow.status === 'active' ? 'Approved by Bridge, our US dollar partner' : 'With Bridge, our US dollar partner: accept terms and verify the business') : 'With Bridge, our US dollar partner', done: bridgeRow?.status === 'active' }] : []),
    { k: 'review', t: 'Aidi review', d: 'Our team checks and switches it on, usually within a working day', done: c.status === 'active' },
    { k: 'open', t: 'Account open', d: c.country === 'US' ? 'Your US account number appears here' : 'Naira and stablecoins appear here', done: c.status === 'active' }
  ]
  const sub = (await asPlatform(() => db().query<{ status: string }>("SELECT status FROM wallet.subscriptions WHERE organization_id = $1 AND code = 'money_account' AND status <> 'cancelled' LIMIT 1", [finvryOrgId]))).rows[0]
  const live = c.status === 'active' && sub?.status !== 'suspended'
  const base = { open: true, live, status: c.status, country: c.country, steps, bridge_links: bridgeRow ? { tos: (bridgeRow.detail as Record<string, any>)?.tos_link ?? null, kyc: (bridgeRow.detail as Record<string, any>)?.kyc_link ?? null } : null, suspended: sub?.status === 'suspended', pricing: pricing(cfgAll), available: avail }
  if (!live) return base
  const inv = await investView(c.id) as Record<string, any>
  const totals = await moneyTotals(c.id)
  return { ...base, ...inv, totals, treasury: await treasuryView(c.id, c.country) }
}
const pricing = (cfg: Awaited<ReturnType<typeof wmSettings>>) => ({ US: { addon: Number(cfg.US.money_addon ?? 0), fee: Number(cfg.US.money_fee_pct ?? 0) }, NG: { addon: Number(cfg.NG.money_addon ?? 0), fee: Number(cfg.NG.money_fee_pct ?? 0) } })

// Balances by currency (confirmed only), for the summary.
async function moneyTotals(clientId: string) {
  const r = (await db().query<{ currency: string; v: string }>("SELECT currency, sum(CASE WHEN kind = 'deposit' THEN amount ELSE -amount END)::text AS v FROM wm.wallet_txns WHERE client_id = $1 AND (status = 'confirmed' OR (kind = 'withdrawal' AND status IN ('requested','processing'))) GROUP BY currency", [clientId])).rows
  const by: Record<string, number> = {}; for (const x of r) by[x.currency] = Math.round(Number(x.v) * 100) / 100
  return { by, usd: (by.USD ?? 0) + (by.USDC ?? 0) + (by.USDT ?? 0), ngn: by.NGN ?? 0 }
}

// ── Treasury: fixed-rate plans ────────────────────────────────────────────────────────────────────────────────────
const TERMS = [3, 6, 12]
const dayMs = 86_400_000
export function earned(p: { principal: number; rate: number; started_on: string; matures_on: string }, at = Date.now()) {
  const start = Date.parse(p.started_on), end = Date.parse(p.matures_on)
  const days = Math.max(0, Math.min(at, end) - start) / dayMs
  return Math.round(p.principal * (p.rate / 100) * (days / 365) * 100) / 100
}
export async function treasuryView(clientId: string, country: 'US' | 'NG') {
  const cfg = (await wmSettings())[country]
  const plans = (await db().query<{ id: string; name: string; currency: string; rate: string; principal: string; term_months: number; started_on: string; matures_on: string; status: string; early_rule: string | null; paid_out: string | null; closed_at: string | null }>(
    "SELECT id, name, currency, rate::text, coalesce(principal, target)::text AS principal, term_months, started_on::text, matures_on::text, status, early_rule, paid_out::text, closed_at::text FROM wm.savings_plans WHERE client_id = $1 AND provider = 'aidi_treasury' ORDER BY status = 'active' DESC, started_on DESC LIMIT 50", [clientId])).rows
  const list = plans.map((p) => { const x = { principal: Number(p.principal), rate: Number(p.rate), started_on: p.started_on, matures_on: p.matures_on }; return { ...p, principal: x.principal, rate: x.rate, earned: p.status === 'active' ? earned(x) : Math.max(0, Number(p.paid_out ?? 0) - x.principal), at_maturity: earned(x, Date.parse(p.matures_on)), progress: Math.min(1, Math.max(0, (Date.now() - Date.parse(p.started_on)) / Math.max(1, Date.parse(p.matures_on) - Date.parse(p.started_on)))) } })
  const rates = TERMS.map((m) => ({ months: m, rate: Number(cfg?.treasury_rates?.[String(m)] ?? 0) })).filter((x) => x.rate > 0)
  return { on: !!cfg?.treasury && rates.length > 0, rates, min: Number(cfg?.treasury_min ?? 0), early: cfg?.treasury_early ?? 'earned', currency: country === 'NG' ? 'NGN' : 'USD', plans: list }
}
// Start a plan: the principal leaves the balance (USD plans from USDC/USDT/USD at $1; naira plans from naira).
export async function treasuryStart(clientId: string, country: 'US' | 'NG', months: number, amount: number, source: string, userId: string) {
  const t = await treasuryView(clientId, country)
  if (!t.on) throw apiError('off', 'Treasury is not available yet.', 400)
  const rate = t.rates.find((x) => x.months === months)?.rate
  if (!rate) throw apiError('invalid', 'Choose a term.')
  if (!(amount > 0) || amount < t.min) throw apiError('invalid', 'The minimum is ' + t.min.toLocaleString('en-US') + '.')
  const ok = t.currency === 'NGN' ? ['NGN'] : ['USDC', 'USDT', 'USD']
  if (!ok.includes(source)) throw apiError('invalid', 'Choose where to pay from.')
  if (amount > await walletAvailable(clientId, source)) throw apiError('invalid', 'That is more than your available ' + source + '.')
  const c = await db().connect()
  try {
    await c.query('BEGIN')
    const p = (await c.query<{ id: string; matures_on: string }>("INSERT INTO wm.savings_plans (client_id, name, currency, rate, principal, term_months, provider, vendor, started_on, matures_on, status, funded_from, early_rule) VALUES ($1,$2,$3,$4,$5,$6,'aidi_treasury','Aidi Wealth',current_date,current_date + make_interval(months => $6),'active',$7,$8) RETURNING id, matures_on::text",
      [clientId, months + '-month ' + (t.currency === 'NGN' ? 'naira' : 'USD'), t.currency, rate, amount, months, source, t.early])).rows[0]!
    await c.query("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, reference, source, detail, created_by) VALUES ($1,$2,'withdrawal',$3,'confirmed',$4,'treasury',$5,$6)", [clientId, source, amount, 'treasury:' + p.id, JSON.stringify({ treasury: { plan: p.id, months, rate } }), userId])
    await c.query('COMMIT')
    wmAlert(clientId, 'started a ' + months + '-month treasury plan: ' + amount.toLocaleString('en-US') + ' ' + source + ' at ' + rate + '%', [['Matures', p.matures_on]])
    return { id: p.id, matures_on: p.matures_on }
  } catch (e) { await c.query('ROLLBACK').catch(() => null); throw e } finally { c.release() }
}
// End a plan: at maturity the principal and interest go back to the balance; early, per the plan's rule.
export async function treasuryClose(planId: string, clientId: string | null, early: boolean) {
  const p = (await db().query<{ id: string; client_id: string; currency: string; principal: string; rate: string; started_on: string; matures_on: string; funded_from: string | null; early_rule: string | null }>(
    "UPDATE wm.savings_plans SET status = CASE WHEN $3 THEN 'closed' ELSE 'matured' END, closed_at = now() WHERE id = $1 AND status = 'active' AND provider = 'aidi_treasury' AND ($2::uuid IS NULL OR client_id = $2) RETURNING id, client_id, currency, principal::text, rate::text, started_on::text, matures_on::text, funded_from, early_rule", [planId, clientId, early])).rows[0]
  if (!p) throw apiError('invalid', 'This plan has already ended.', 409)
  const x = { principal: Number(p.principal), rate: Number(p.rate), started_on: p.started_on, matures_on: p.matures_on }
  const interest = early && p.early_rule === 'none' ? 0 : earned(x)
  const back = Math.round((x.principal + interest) * 100) / 100, cur = p.funded_from || (p.currency === 'NGN' ? 'NGN' : 'USDC')
  await db().query("UPDATE wm.savings_plans SET paid_out = $2 WHERE id = $1", [p.id, back])
  await db().query("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, reference, source, detail) VALUES ($1,$2,'deposit',$3,'confirmed',$4,'treasury',$5)", [p.client_id, cur, back, 'treasury-end:' + p.id, JSON.stringify({ treasury: { plan: p.id, interest, early } })])
  wmAlert(p.client_id, (early ? 'ended a treasury plan early: ' : 'treasury plan matured: ') + back.toLocaleString('en-US') + ' ' + cur + ' back to the balance (interest ' + interest + ')', [['Plan', p.id]])
  return { back, interest, currency: cur }
}
// Scheduled: pay out plans that have matured, and tell staff a week before a plan matures.
export async function treasuryRun() {
  const due = (await db().query<{ id: string }>("SELECT id FROM wm.savings_plans WHERE provider = 'aidi_treasury' AND status = 'active' AND matures_on <= current_date LIMIT 100")).rows
  for (const d of due) await treasuryClose(d.id, null, false).catch((e) => console.error('[treasury] mature', d.id, (e as Error).message))
  const soon = (await db().query<{ id: string; client_id: string; principal: string; currency: string; matures_on: string }>("UPDATE wm.savings_plans SET reminded_at = now() WHERE provider = 'aidi_treasury' AND status = 'active' AND reminded_at IS NULL AND matures_on <= current_date + 7 RETURNING id, client_id, principal::text, currency, matures_on::text")).rows
  for (const s of soon) wmAlert(s.client_id, 'treasury plan matures on ' + s.matures_on + ': ' + Number(s.principal).toLocaleString('en-US') + ' ' + s.currency + ' plus interest goes back to their balance', [['Plan', s.id]])
  return { matured: due.length, reminded: soon.length }
}
