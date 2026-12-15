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
  return (await db().query<{ id: string; name: string; country: 'US' | 'NG'; status: string; kyc_status: string; created_at: string; flags: Record<string, unknown> | null; is_test: boolean }>(
    'SELECT id, name, country, status, kyc_status, created_at, flags, is_test FROM wm.clients WHERE finvry_org_id = $1', [finvryOrgId])).rows[0] ?? null
}

// The fee on conversions for Finvry companies (Wealth → Settings, per country). Wealth clients pay none here.
export async function moneyFeePct(clientId: string) {
  const c = (await db().query<{ country: 'US' | 'NG'; finvry_org_id: string | null }>('SELECT country, finvry_org_id FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  if (!c?.finvry_org_id) return 0
  return Number((await wmSettings())[c.country]?.money_fee_pct ?? 0)
}
// Nigerian companies (Aidi Technology Limited holds the balance): the fee is its own line in the balance, once per
// movement. US companies pay Aidi's fee as Bridge's developer fee; nothing is taken from a balance there.
export async function moneyFee(clientId: string, currency: string, base: number, label: string, ref: string) {
  const pct = await moneyFeePct(clientId)
  const fee = Math.round(base * pct) / 100
  if (!(fee > 0)) return 0
  await db().query("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, reference, source, detail) SELECT $1,$2,'withdrawal',$3,'confirmed',$4,'fee',$5 WHERE NOT EXISTS (SELECT 1 FROM wm.wallet_txns WHERE reference = $4 AND source = 'fee')", [clientId, currency, fee, 'fee:' + ref, JSON.stringify({ fee: { pct, label } })])
  return fee
}

// Open: create the business client (once), start the business check, and add the monthly add-on to Finvry billing.
// For now Aidi Money is for one company per person: the first company they created (the earliest one where they are an
// admin or GP). Accounts already open elsewhere keep working.
export async function firstCompanyOf(userId: string) {
  return (await asPlatform(() => db().query<{ id: string; name: string }>("SELECT o.id, o.name FROM core.user_roles r JOIN core.organizations o ON o.id = r.organization_id WHERE r.user_id = $1 AND r.role_code IN ('admin', 'gp') AND o.kind = 'company' ORDER BY o.created_at, o.id LIMIT 1", [userId]))).rows[0] ?? null
}
export async function moneyOpen(event: H3Event, finvryOrgId: string, user: { userId: string; email?: string | null }) {
  const org = await orgOf(finvryOrgId)
  const first = await firstCompanyOf(user.userId)
  if (first && first.id !== finvryOrgId && !(await inAidi(() => moneyClient(finvryOrgId)))) throw apiError('invalid', 'For now, Aidi Money is for one company per account: ' + first.name + ', the first company you created.')
  return inAidi(async () => {
    const cfg = (await wmSettings())[org.country] as unknown as Record<string, unknown>
    if (!available(cfg, org.country)) throw apiError('off', 'This is not available.', 400)
    let c = await moneyClient(finvryOrgId)
    if (!c) {
      await db().query("INSERT INTO wm.clients (name, kind, country, model, status, contact_name, email, finvry_org_id, tag) VALUES ($1,'business',$2,'self_directed','onboarding',$3,$4,$5,'Aidi Business')", [org.name, org.country, null, user.email ?? null, finvryOrgId])
      c = await moneyClient(finvryOrgId)
      wmAlert(c!.id, 'opened an Aidi Money account (' + org.name + ')', [['Action', 'Approve in Wealth → client (Aidi Money)']])
    }
    // US: the company's own account at its money provider. Bridge verifies a business on its own site; BitGo business
    // verification is done with Aidi's form (next step), so nothing starts here for it.
    if (org.country === 'US' && (await railsFor(c!.id)).bridge) await bridgeStart(c!.id).catch((e) => { console.error('[money] bridge start', (e as Error).message) })
    return moneyView(finvryOrgId)
  })
}
// A company's country: Nigerian companies (naira billing or country Nigeria) are run by Aidi Technology Limited;
// every other company by Aidi Wealth LLC (US), where money is held by Bridge in the company's own name.
async function orgOf(finvryOrgId: string) {
  const org = (await asPlatform(() => db().query<{ name: string; country: string | null; currency: string | null }>("SELECT name, settings->>'country' AS country, settings->>'currency' AS currency FROM core.organizations WHERE id = $1", [finvryOrgId]))).rows[0]
  if (!org) throw apiError('not_found', 'Not found', 404)
  return { name: org.name, country: (org.currency === 'NGN' || /^\s*(nigeria|ng)\s*$/i.test(org.country ?? '') ? 'NG' : 'US') as 'US' | 'NG' }
}
// Switched off means hidden: a company only sees Aidi Money when its country's track is open.
const available = (cfg: Record<string, unknown>, country: 'US' | 'NG') => !!cfg.finvry_money && (country === 'US' ? bizFlag(cfg, null, 'usd_account') && !!cfg.bridge : bizFlag(cfg, null, 'ng_company_track'))

// Staff: approve, pause or close a company's money account; approving starts the monthly add-on in Finvry billing.
export async function moneyDecide(clientId: string, action: 'approve' | 'pause' | 'close') {
  const c = (await db().query<{ finvry_org_id: string | null; country: 'US' | 'NG'; name: string }>('SELECT finvry_org_id, country, name FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  if (!c?.finvry_org_id) throw apiError('invalid', ('This is not a ' + businessName() + ' money account.'))
  const status = action === 'approve' ? 'active' : action === 'pause' ? 'paused' : 'closed'
  if (action === 'approve') {
    const row = (await db().query<{ flags: Record<string, unknown> | null; is_test: boolean }>('SELECT flags, is_test FROM wm.clients WHERE id = $1', [clientId])).rows[0]
    const f = row?.is_test ? row.flags : null
    const cfg = (await wmSettings())[c.country] as unknown as Record<string, unknown>
    if (c.country === 'NG' && !bizFlag(cfg, f, 'ng_company_track')) throw apiError('invalid', 'The Nigerian company track is off (Wealth → Settings, or Test switches on an internal test account).')
    if (c.country === 'US' && !bizFlag(cfg, f, 'usd_account')) throw apiError('invalid', 'USD account and payouts is off (Wealth → Settings, or Test switches on an internal test account).')
  }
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
export async function moneyView(finvryOrgId: string, userId?: string) {
  const c = await moneyClient(finvryOrgId)
  const cfgAll = await wmSettings()
  if (!c) { const org = await orgOf(finvryOrgId); const first = userId ? await firstCompanyOf(userId) : null; const on = available(cfgAll[org.country] as unknown as Record<string, unknown>, org.country) && (!first || first.id === finvryOrgId); return { open: false, available: on, country: org.country, treasury_available: on && org.country === 'NG' && !!cfgAll.NG.treasury, pricing: pricing(cfgAll)[org.country] } }
  const cfgC = cfgAll[c.country] as unknown as Record<string, unknown>, bf = bizFlags(cfgC, c.is_test ? c.flags : null)
  const prov = c.country === 'US' ? (await railsFor(c.id)).provider : null
  const bridgeRow = prov === 'bridge' ? await providerRow(c.id, 'bridge') : null
  const caasRow = prov === 'bitgo' ? await providerRow(c.id, 'bitgo_caas') : null
  const caasD = (caasRow?.detail ?? {}) as Record<string, any>
  const kyc = caasD.kyb?.submitted_at && caasD.kyc_status === 'in review' ? await kybDecision(c.id).catch(() => 'in review') : String(caasD.kyc_status ?? '')
  const steps = [
    { k: 'details', t: 'Company details', d: ('From your ' + businessName() + ' profile'), done: true },
    ...(c.country === 'US' ? [prov === 'bridge'
      ? { k: 'verify', t: 'Verify the company', d: bridgeRow?.status === 'active' ? 'Approved by the partner that holds your account' : 'With the partner that holds your account: accept the terms and verify the business', done: bridgeRow?.status === 'active' }
      : { k: 'verify', t: 'Verify the company', d: kyc === 'approved' ? 'Approved by the custodian that holds your account' : kyc === 'declined' ? 'Not approved. Aidi will be in touch.' : kyc === 'in review' ? 'Submitted. The custodian is checking it, usually within a few working days' : 'Company details, the people behind it and a few documents, sent to the custodian that will hold your account', done: kyc === 'approved' }] : []),
    { k: 'review', t: 'Aidi review', d: 'Our team checks and switches it on, usually within a working day', done: c.status === 'active' },
    { k: 'open', t: 'Account open', d: c.country === 'US' ? 'Your US account number appears here' : 'Naira and stablecoins appear here', done: c.status === 'active' }
  ]
  const sub = (await asPlatform(() => db().query<{ status: string }>("SELECT status FROM wallet.subscriptions WHERE organization_id = $1 AND code = 'money_account' AND status <> 'cancelled' LIMIT 1", [finvryOrgId]))).rows[0]
  const live = c.status === 'active' && sub?.status !== 'suspended'
  const base = { open: true, live, status: c.status, country: c.country, steps, bridge_links: bridgeRow ? { tos: (bridgeRow.detail as Record<string, any>)?.tos_link ?? null, kyc: (bridgeRow.detail as Record<string, any>)?.kyc_link ?? null } : null, kyb: prov === 'bitgo' ? { ...kybView(caasD.kyb), status: kyc || null } : null, suspended: sub?.status === 'suspended', treasury_available: c.country === 'NG' && bf.treasury, pricing: pricing(cfgAll)[c.country] }
  if (!live) return base
  const inv = await investView(c.id) as Record<string, any>
  const totals = c.country === 'US' ? usTotals(inv) : await moneyTotals(c.id)
  // Founders staff mark as eligible see the Aidi wealth side, by invitation.
  return { ...base, ...inv, totals, treasury: c.country === 'NG' ? await treasuryView(c.id, c.country, c.is_test ? c.flags : null) : null, invite: bf.wealth_invite ? { url: 'https://app.joinaidi.com/aidi' } : null }
}
const pricing = (cfg: Awaited<ReturnType<typeof wmSettings>>) => ({ US: { addon: Number(cfg.US.money_addon ?? 0), fee: Number(cfg.US.money_fee_pct ?? 0) }, NG: { addon: Number(cfg.NG.money_addon ?? 0), fee: Number(cfg.NG.money_fee_pct ?? 0) } })

// US: the balance Bridge reports for the company's own wallet. Nigeria: the ledger (Aidi Technology Limited holds it).
export const usTotals = (inv: Record<string, any>) => { const c = Number(inv.stable?.balances?.USDC ?? 0), d = Number(inv.stable?.balances?.USD ?? 0); return { by: { USDC: c, USD: d }, usd: c + d, ngn: 0 } }
export async function moneyTotals(clientId: string) {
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
export async function treasuryView(clientId: string, country: 'US' | 'NG', flags?: Record<string, unknown> | null) {
  const cfg = (await wmSettings())[country]
  const bf = bizFlags(cfg as unknown as Record<string, unknown>, flags ?? null)
  const plans = (await db().query<{ id: string; name: string; currency: string; rate: string; principal: string; term_months: number; started_on: string; matures_on: string; status: string; early_rule: string | null; paid_out: string | null; closed_at: string | null }>(
    "SELECT id, name, currency, rate::text, coalesce(principal, target)::text AS principal, term_months, started_on::text, matures_on::text, status, early_rule, paid_out::text, closed_at::text FROM wm.savings_plans WHERE client_id = $1 AND provider = 'aidi_treasury' ORDER BY status = 'active' DESC, started_on DESC LIMIT 50", [clientId])).rows
  const list = plans.map((p) => { const x = { principal: Number(p.principal), rate: Number(p.rate), started_on: p.started_on, matures_on: p.matures_on }; return { ...p, principal: x.principal, rate: x.rate, earned: p.status === 'active' ? earned(x) : Math.max(0, Number(p.paid_out ?? 0) - x.principal), at_maturity: earned(x, Date.parse(p.matures_on)), progress: Math.min(1, Math.max(0, (Date.now() - Date.parse(p.started_on)) / Math.max(1, Date.parse(p.matures_on) - Date.parse(p.started_on)))) } })
  const rates = TERMS.map((m) => ({ months: m, rate: Number(cfg?.treasury_rates?.[String(m)] ?? 0) })).filter((x) => x.rate > 0)
  // With rate display off, no rate or interest figure leaves the server; terms are shown without numbers.
  const show = bf.rate_display
  return { on: bf.treasury && rates.length > 0, show_rates: show, rates: show ? rates : rates.map((x) => ({ months: x.months, rate: null })), plans: show ? list : list.map((p) => ({ ...p, rate: null, earned: null, at_maturity: null })), min: Number(cfg?.treasury_min ?? 0), early: cfg?.treasury_early ?? 'earned', currency: country === 'NG' ? 'NGN' : 'USD' }
}
// Start a plan: the principal leaves the balance (USD plans from USDC/USDT/USD at $1; naira plans from naira).
export async function treasuryStart(clientId: string, country: 'US' | 'NG', months: number, amount: number, source: string, userId: string) {
  if (country !== 'NG') throw apiError('off', 'Treasury is not available.', 400)
  const row = (await db().query<{ flags: Record<string, unknown> | null; is_test: boolean }>('SELECT flags, is_test FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  const flags = row?.is_test ? row.flags : null
  const t = await treasuryView(clientId, country, flags)
  if (!t.on) throw apiError('off', 'Treasury is not available yet.', 400)
  const rate = (TERMS.includes(months) ? Number((await wmSettings())[country]?.treasury_rates?.[String(months)] ?? 0) : 0) || null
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

// Staff, internal test accounts only: a switch on or off for this account (true / false), or the global setting (null).
export async function moneyFlags(clientId: string, set: Record<string, boolean | null>) {
  const cur = (await db().query<{ flags: Record<string, unknown> | null; is_test: boolean }>('SELECT flags, is_test FROM wm.clients WHERE id = $1 AND finvry_org_id IS NOT NULL', [clientId])).rows[0]
  if (!cur) throw apiError('invalid', 'This is not an Aidi Money account.')
  if (!cur.is_test) throw apiError('invalid', 'Switches per company are for internal test accounts only.')
  const next: Record<string, unknown> = { ...(cur.flags ?? {}) }
  for (const [k, v] of Object.entries(set)) { if (!(BIZ_FLAG_KEYS as string[]).includes(k)) continue; if (v === null) delete next[k]; else next[k] = v }
  await db().query('UPDATE wm.clients SET flags = $2 WHERE id = $1', [clientId, JSON.stringify(next)])
  return next
}

// Aidi Money for an Aidi client (their own account; no add-on, no Aidi review step). US: live once their account at
// the US provider is open. Nigeria: live when naira or stablecoins are switched on for them.
export async function wealthMoneyView(clientId: string) {
  const inv = await investView(clientId) as Record<string, any>
  const us = inv.country === 'US'
  const on = us ? !!(inv.caas || inv.bridge) : !!(inv.enabled?.stable || inv.enabled?.wallet)
  const live = on && (us ? !!(inv.caas?.open || (inv.bridge?.status === 'active' && inv.bridge?.deposit)) : true)
  return { ...inv, open: true, wealth: true, on, live, status: 'active', steps: [], kyb: null, pricing: { addon: 0, fee: 0 }, treasury: null, totals: live ? (us ? usTotals(inv) : await moneyTotals(clientId)) : { by: {}, usd: 0, ngn: 0 } }
}
