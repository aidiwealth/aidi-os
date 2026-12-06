// Public Markets trading maths: sizing trades for an account from the valuations, the checks each trade must pass,
// and what a fill does to the position, the cash and the books. Plain functions, no data access, tested in
// tests/sheets. The AI never sizes trades: these rules do, from the account's risk level, its target mix and the
// signals the valuation model produced.
import { DEFAULT_SIGNAL, type Signal, type SignalRules } from './quant'

// Limits by risk level (percent of the account): the most in one company, the most in crypto, the least in cash.
// private: the most in pre-IPO companies (secondaries through SPVs), which are illiquid for years.
export const RISK_LIMITS: Record<string, { label: string; single: number; crypto: number; cash: number; private: number }> = {
  conservative: { label: 'Conservative', single: 3, crypto: 0, cash: 30, private: 0 },
  moderately_conservative: { label: 'Moderately conservative', single: 5, crypto: 2, cash: 25, private: 5 },
  moderate: { label: 'Moderate', single: 7, crypto: 5, cash: 20, private: 10 },
  growth: { label: 'Growth', single: 10, crypto: 8, cash: 10, private: 15 },
  aggressive: { label: 'Aggressive', single: 15, crypto: 15, cash: 5, private: 20 }
}

// ── The playbook ─────────────────────────────────────────────────────────────────────────────────────────────
// Every rule the desk trades by, in one record the team can read and change (Public markets → Playbook). A change is
// saved as a new version; these defaults apply until the first one. The AI reads the same record: it researches and
// reviews, and these rules (never the AI) turn values into signals and trades.
export interface RiskLimit { label: string; single: number; crypto: number; cash: number; private: number }
export interface MarketRules {
  risk: Record<string, RiskLimit>
  signal: SignalRules
  sizing: { strong_add: number; buy_add: number; trim_by: number; min_trade: number; min_trade_pct: number; stock_slip: number; crypto_slip: number }
  // The ETF part of each account's target mix is filled from this list, by weight; drift inside the band is left alone.
  etf: { core: { symbol: string; weight: number; why: string }[]; band: number }
  private: { strong: number; buy: number; hold: number; strong_share: number; buy_share: number }
  // What the desk is looking for, for the AI's reviews and research (themes it should weigh, and the house view).
  themes: string[]
  notes: string
}
export const DEFAULT_RULES: MarketRules = {
  risk: RISK_LIMITS,
  signal: DEFAULT_SIGNAL,
  sizing: { strong_add: 4, buy_add: 2, trim_by: 2, min_trade: 100, min_trade_pct: 0.5, stock_slip: 0.2, crypto_slip: 0.5 },
  etf: { band: 2, core: [
    { symbol: 'TOTL', weight: 25, why: 'Actively managed core bonds paying a monthly distribution' },
    { symbol: 'SCHD', weight: 25, why: 'US companies with long records of paying and raising dividends' },
    { symbol: 'VIG', weight: 15, why: 'Dividend growers, quality tilt' },
    { symbol: 'SGOV', weight: 20, why: 'Treasury bills, monthly income, near-cash' },
    { symbol: 'JEPI', weight: 15, why: 'S&P 500 income with covered calls, monthly distribution' }] },
  private: { strong: 25, buy: 10, hold: -10, strong_share: 100, buy_share: 50 },
  themes: ['AI data-centre build-out: power, cooling, electrical and mechanical contractors, memory and storage, copper, networking', 'Income: ETFs and companies that pay a steady dividend'],
  notes: ''
}
// A stored playbook, checked and filled in from the defaults, so a missing or bad value never breaks a trade.
export function normalizeRules(x: unknown): MarketRules {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<MarketRules>, D = DEFAULT_RULES
  const n = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
  const risk: Record<string, RiskLimit> = {}
  for (const [k, d] of Object.entries(D.risk)) { const r = (o.risk?.[k] ?? {}) as Partial<RiskLimit>; risk[k] = { label: d.label, single: n(r.single, d.single, 0, 100), crypto: n(r.crypto, d.crypto, 0, 100), cash: n(r.cash, d.cash, 0, 100), private: n(r.private, d.private, 0, 100) } }
  const sg = (o.signal ?? {}) as Partial<SignalRules>, sz = (o.sizing ?? {}) as Partial<MarketRules['sizing']>, pv = (o.private ?? {}) as Partial<MarketRules['private']>
  const core = Array.isArray(o.etf?.core) ? o.etf!.core.filter((c) => c && /^[A-Z0-9.\-]{1,12}$/.test(String(c.symbol)) && Number(c.weight) > 0).slice(0, 20).map((c) => ({ symbol: String(c.symbol), weight: n(c.weight, 0, 0, 100), why: String(c.why ?? '').slice(0, 200) })) : D.etf.core
  return {
    risk,
    signal: { strong: n(sg.strong, D.signal.strong, -100, 200), buy: n(sg.buy, D.signal.buy, -100, 200), trim: n(sg.trim, D.signal.trim, -200, 100), sell: n(sg.sell, D.signal.sell, -200, 100), edge: n(sg.edge, D.signal.edge, -50, 50) },
    sizing: { strong_add: n(sz.strong_add, D.sizing.strong_add, 0, 50), buy_add: n(sz.buy_add, D.sizing.buy_add, 0, 50), trim_by: n(sz.trim_by, D.sizing.trim_by, 0, 50), min_trade: n(sz.min_trade, D.sizing.min_trade, 0, 1e6), min_trade_pct: n(sz.min_trade_pct, D.sizing.min_trade_pct, 0, 20), stock_slip: n(sz.stock_slip, D.sizing.stock_slip, 0, 5), crypto_slip: n(sz.crypto_slip, D.sizing.crypto_slip, 0, 5) },
    etf: { core, band: n(o.etf?.band, D.etf.band, 0, 20) },
    private: { strong: n(pv.strong, D.private.strong, -100, 200), buy: n(pv.buy, D.private.buy, -100, 200), hold: n(pv.hold, D.private.hold, -200, 100), strong_share: n(pv.strong_share, D.private.strong_share, 0, 100), buy_share: n(pv.buy_share, D.private.buy_share, 0, 100) },
    themes: Array.isArray(o.themes) ? o.themes.map((t) => String(t).trim().slice(0, 300)).filter(Boolean).slice(0, 20) : D.themes,
    notes: typeof o.notes === 'string' ? o.notes.slice(0, 4000) : D.notes
  }
}
// Problems that would make the rules contradict themselves (shown before saving).
export function rulesProblems(r: MarketRules): string[] {
  const p: string[] = []
  if (!(r.signal.strong >= r.signal.buy && r.signal.buy > r.signal.trim && r.signal.trim > r.signal.sell)) p.push('Stock signals must run strong buy ≥ buy > trim > sell.')
  if (!(r.private.strong >= r.private.buy && r.private.buy > r.private.hold)) p.push('Pre-IPO signals must run strong buy ≥ buy > hold.')
  for (const [k, l] of Object.entries(r.risk)) if (l.cash + l.private > 100) p.push(l.label + ': the cash floor and the pre-IPO limit add up to more than 100%.'); else void k
  const w = r.etf.core.reduce((a, c) => a + c.weight, 0)
  if (r.etf.core.length && Math.round(w) !== 100) p.push('The ETF weights add up to ' + Math.round(w) + '%, not 100%.')
  if (new Set(r.etf.core.map((c) => c.symbol)).size !== r.etf.core.length) p.push('An ETF is listed twice.')
  return p
}
export const limitsFor = (risk: string, rules?: MarketRules) => (rules?.risk ?? RISK_LIMITS)[risk] ?? (rules?.risk ?? RISK_LIMITS).moderate!

export interface Holding { symbol: string; kind: 'stock' | 'etf' | 'crypto'; qty: number; price: number; signal?: Signal | null; mos?: number | null; label?: string | null; dataOk?: boolean; priceFresh?: boolean }
export interface Check { name: string; ok: boolean; detail: string }
export interface Draft { symbol: string; side: 'buy' | 'sell'; qty: number; limit: number; notional: number; weight_now: number; weight_after: number; reason: string; checks: Check[] }
export interface SizeInput { cash: number; holdings: Holding[]; candidates: Holding[]; risk: string; fractional: boolean; open: string[]; dailyUsed: number; dailyLimit: number; rules?: MarketRules; etfTarget?: number; etfs?: Holding[] }

const r2 = (x: number) => Math.round(x * 100) / 100
const pctS = (x: number) => (Math.round(x * 10) / 10).toFixed(1) + '%'
export const accountValue = (cash: number, h: Holding[]) => cash + h.reduce((a, x) => a + x.qty * x.price, 0)

// Size the trades one account should make now. Stocks move towards a target weight set by their signal (add 4 points
// for a strong buy, 2 for a buy, trim 2, sell all), never above the single-company limit; crypto is only trimmed back
// under its limit; buys are paid from cash above the cash floor, best margin of safety first; tiny trades are dropped.
export function sizeTrades(i: SizeInput): Draft[] {
  const R = i.rules ?? DEFAULT_RULES, S = R.sizing, L = limitsFor(i.risk, R), V = accountValue(i.cash, i.holdings)
  if (!(V > 0)) return []
  const min = Math.max(S.min_trade, V * S.min_trade_pct / 100), floor = (V * L.cash) / 100
  let spare = i.cash - floor, used = i.dailyUsed
  const out: Draft[] = []
  const all = [...i.holdings, ...i.candidates.filter((c) => !i.holdings.some((h) => h.symbol === c.symbol)), ...(i.etfs ?? []).filter((c) => !i.holdings.some((h) => h.symbol === c.symbol))]
  const qtyOf = (amount: number, price: number) => (i.fractional ? Math.floor((amount / price) * 1e4) / 1e4 : Math.floor(amount / price))
  const push = (h: Holding, side: 'buy' | 'sell', qty: number, reason: string) => {
    if (!(qty > 0)) return
    const limit = r2(h.price * (side === 'buy' ? 1 : -1) * (h.kind === 'crypto' ? S.crypto_slip : S.stock_slip) / 100 + h.price)
    const notional = r2(qty * limit), now = ((h.qty * h.price) / V) * 100
    const after = (((h.qty + (side === 'buy' ? qty : -qty)) * h.price) / V) * 100
    const cashAfter = i.cash + (side === 'buy' ? -notional : notional) - out.reduce((a, d) => a + (d.side === 'buy' ? d.notional : -d.notional), 0)
    const checks: Check[] = [
      { name: 'Single-company limit', ok: h.kind !== 'stock' || after <= L.single + 0.01, detail: pctS(after) + ' of ' + L.single + '%' },
      { name: 'Cash floor', ok: side === 'sell' || cashAfter >= floor - 0.01, detail: 'cash stays ' + pctS((cashAfter / V) * 100) + ', floor ' + L.cash + '%' },
      { name: 'Price is fresh', ok: h.priceFresh !== false, detail: h.priceFresh === false ? 'price older than 15 minutes' : 'live price' },
      { name: 'Valuation data', ok: h.kind !== 'stock' || h.dataOk !== false, detail: h.kind !== 'stock' ? 'not needed' : h.dataOk === false ? 'filings out of date' : 'filings current' },
      { name: 'No open trade in it', ok: !i.open.includes(h.symbol), detail: i.open.includes(h.symbol) ? 'already waiting' : 'none waiting' },
      { name: 'Daily limit', ok: used + notional <= i.dailyLimit, detail: '$' + Math.round(used + notional).toLocaleString('en-US') + ' of $' + Math.round(i.dailyLimit).toLocaleString('en-US') }]
    used += notional
    out.push({ symbol: h.symbol, side, qty, limit, notional, weight_now: r2(now), weight_after: r2(after), reason, checks })
  }
  // Sells and trims first (they free cash), then buys by margin of safety.
  const cryptoW = all.filter((h) => h.kind === 'crypto').reduce((a, h) => a + h.qty * h.price, 0) / V * 100
  for (const h of all) {
    if (!h.qty) continue
    const w = ((h.qty * h.price) / V) * 100
    let target = w, why = ''
    if (h.kind === 'stock') {
      if (h.signal === 'sell') { target = 0; why = 'The price is well above our value (margin of safety ' + pctS(h.mos ?? 0) + '): sell.' }
      else if (h.signal === 'trim') { target = Math.max(0, w - S.trim_by); why = 'The price is above our value (margin of safety ' + pctS(h.mos ?? 0) + '): trim by about ' + S.trim_by + ' points.' }
      if (target > L.single) { target = L.single; why = why || 'Above the ' + L.single + '% single-company limit: trim back to it.' }
      else if (w > L.single) { target = Math.min(target, L.single); why = why || 'Above the ' + L.single + '% single-company limit: trim back to it.' }
    } else if (h.kind === 'crypto' && cryptoW > L.crypto) { target = w * (L.crypto / cryptoW); why = 'Crypto is ' + pctS(cryptoW) + ' of the account, above the ' + L.crypto + '% limit: trim back.' }
    if (target >= w) continue
    const amount = ((w - target) / 100) * V
    if (amount < min && target > 0) continue
    const qty = target === 0 ? h.qty : Math.min(h.qty, qtyOf(amount, h.price))
    if (qty > 0) { push(h, 'sell', qty, why); spare += qty * h.price }
  }
  // ETFs: the account's ETF target is filled from the playbook's ETF list by weight (trimmed when well above it).
  if (i.etfTarget != null && R.etf.core.length) {
    const etfW = all.filter((h) => h.kind === 'etf').reduce((a, h) => a + h.qty * h.price, 0) / V * 100
    const tot = R.etf.core.reduce((a, c) => a + c.weight, 0) || 1
    if (etfW > i.etfTarget + R.etf.band) {
      for (const h of all.filter((x) => x.kind === 'etf' && x.qty > 0)) {
        const amount = ((h.qty * h.price) / V) * (etfW - i.etfTarget) / etfW * V
        if (amount < min) continue
        const qty = Math.min(h.qty, qtyOf(amount, h.price))
        if (qty > 0) { push(h, 'sell', qty, 'ETFs are ' + pctS(etfW) + ' of the account, above the ' + i.etfTarget + '% target: trim back.'); spare += qty * h.price }
      }
    } else if (etfW < i.etfTarget - R.etf.band) {
      for (const c of R.etf.core) {
        const h = all.find((x) => x.symbol === c.symbol && x.kind === 'etf')
        if (!h || h.priceFresh === false) continue
        const w = ((h.qty * h.price) / V) * 100, goal = (i.etfTarget * c.weight) / tot
        let amount = Math.min(((goal - w) / 100) * V, spare)
        if (amount < min) continue
        const qty = qtyOf(amount, h.price * (1 + S.stock_slip / 100))
        if (qty <= 0) continue
        amount = qty * h.price; spare -= amount
        push(h, 'buy', qty, 'ETF target ' + i.etfTarget + '% (now ' + pctS(etfW) + '): ' + c.symbol + ' is ' + Math.round(c.weight) + '% of the ETF list' + (c.why ? ' (' + c.why.charAt(0).toLowerCase() + c.why.slice(1) + ')' : '') + '.')
      }
    }
  }
  const buys = all.filter((h) => h.kind === 'stock' && (h.signal === 'buy' || h.signal === 'strong_buy') && h.dataOk !== false).sort((a, b) => (b.mos ?? 0) - (a.mos ?? 0))
  for (const h of buys) {
    const w = ((h.qty * h.price) / V) * 100, target = Math.min(L.single, w + (h.signal === 'strong_buy' ? S.strong_add : S.buy_add))
    let amount = Math.min(((target - w) / 100) * V, spare)
    if (amount < min) continue
    const qty = qtyOf(amount, h.price * (1 + S.stock_slip / 100))
    if (qty <= 0) continue
    amount = qty * h.price
    spare -= amount
    push(h, 'buy', qty, (h.signal === 'strong_buy' ? 'Strong buy' : 'Buy') + ': the price is ' + pctS(h.mos ?? 0) + ' below our value' + (h.qty ? ', so add to the position' : ', so start a position') + ', staying under the ' + L.single + '% limit.' + (h.label ? ' AI review: ' + h.label : ''))
  }
  return out
}

// What a fill does to a position and to cash. Cost is the average cost of the shares held: a sale takes out its share of
// the cost, and the difference from what it raised is the realised gain.
export interface FillEffect { qty: number; cost: number; cash_change: number; cost_out: number; realised: number; amount: number }
export function applyFill(pos: { qty: number; cost: number } | null, f: { side: 'buy' | 'sell'; qty: number; price: number; fees: number }): FillEffect {
  const q0 = pos?.qty ?? 0, c0 = pos?.cost ?? 0, gross = f.qty * f.price
  if (f.side === 'buy') { const amount = r2(gross + f.fees); return { qty: q0 + f.qty, cost: r2(c0 + amount), cash_change: -amount, cost_out: 0, realised: 0, amount } }
  if (f.qty > q0 + 1e-9) throw new Error('Selling more than the account holds')
  const costOut = q0 ? r2((c0 * f.qty) / q0) : 0, proceeds = r2(gross - f.fees)
  return { qty: Math.max(0, q0 - f.qty), cost: r2(Math.max(0, c0 - costOut)), cash_change: proceeds, cost_out: costOut, realised: r2(proceeds - costOut), amount: proceeds }
}
// The journal lines for a fill in a company's books (debits equal credits).
export function fillJournal(e: FillEffect, side: 'buy' | 'sell', kind: 'stock' | 'etf' | 'crypto', brokerName: string): { account: string; debit: number; credit: number }[] {
  const inv = kind === 'crypto' ? 'Investments: crypto' : 'Investments: listed securities', cash = 'Cash at broker: ' + brokerName
  if (side === 'buy') return [{ account: inv, debit: e.amount, credit: 0 }, { account: cash, debit: 0, credit: e.amount }]
  const lines = [{ account: cash, debit: e.amount, credit: 0 }, { account: inv, debit: 0, credit: e.cost_out }]
  if (e.realised > 0) lines.push({ account: 'Realised gain on investments', debit: 0, credit: e.realised })
  if (e.realised < 0) lines.push({ account: 'Realised loss on investments', debit: -e.realised, credit: 0 })
  return lines
}

// ── Pre-IPO (secondaries through an SPV) ─────────────────────────────────────────────────────────────────────────
// What an investor really pays per share once the SPV's fee is added, the gap to our base value (positive: the price
// is below the value) and the signal: strong buy 25% or more below, buy 10%, hold within 10% either side, else pass.
export type PrivateSignal = 'strong_buy' | 'buy' | 'hold' | 'pass'
export function privateSignal(base: number | null, offer: number | null, feePct: number, rules?: MarketRules): { effective: number | null; mos: number | null; signal: PrivateSignal | null } {
  const P = (rules ?? DEFAULT_RULES).private
  if (!(offer && offer > 0)) return { effective: null, mos: null, signal: null }
  const effective = r2(offer * (1 + (feePct || 0) / 100))
  if (!(base && base > 0)) return { effective, mos: null, signal: null }
  const mos = Math.round(((base - effective) / base) * 1000) / 10
  return { effective, mos, signal: mos >= P.strong ? 'strong_buy' : mos >= P.buy ? 'buy' : mos > P.hold ? 'hold' : 'pass' }
}
// How much one account should put in: up to its pre-IPO limit (a strong buy uses all the room, a buy half), in whole
// thousands, never below the deal's minimum. Retirement plans and client accounts get nothing here (clients say they
// are interested from their portal; plans cannot hold SPV interests).
export function sizePrivate(i: { value: number; privateNow: number; risk: string; signal: PrivateSignal | null; min: number; retirement: boolean; client: boolean; open: boolean; rules?: MarketRules }): { amount: number; reason: string; checks: Check[] } {
  const P = (i.rules ?? DEFAULT_RULES).private, L = limitsFor(i.risk, i.rules), now = i.value > 0 ? (i.privateNow / i.value) * 100 : 0
  const room = Math.max(0, (L.private / 100) * i.value - i.privateNow)
  const share = i.signal === 'strong_buy' ? P.strong_share / 100 : i.signal === 'buy' ? P.buy_share / 100 : 0
  const amount = Math.floor((room * share) / 1000) * 1000
  const after = i.value > 0 ? ((i.privateNow + amount) / i.value) * 100 : 0
  const checks: Check[] = [
    { name: 'Pre-IPO limit', ok: after <= L.private + 0.01, detail: pctS(now) + ' → ' + pctS(after) + ' of ' + L.private + '%' },
    { name: 'Not a retirement plan', ok: !i.retirement, detail: i.retirement ? 'plans cannot hold SPV interests' : 'taxable account' },
    { name: 'Not a client account', ok: !i.client, detail: i.client ? 'the client decides in their portal' : 'group account' },
    { name: 'Deal minimum', ok: amount >= i.min, detail: '$' + Math.round(i.min).toLocaleString('en-US') + ' minimum' },
    { name: 'No open commitment in it', ok: !i.open, detail: i.open ? 'already waiting' : 'none waiting' }]
  const reason = i.retirement ? 'Retirement plans cannot hold SPV interests.' : i.client ? 'Client account: the client says they are interested from their portal.' : !share ? 'The signal is ' + (i.signal ?? 'not set') + ': no new money.' : L.private === 0 ? 'The ' + L.label + ' level holds no pre-IPO companies.' : amount < i.min ? 'Room left under the ' + L.private + '% limit ($' + Math.round(room).toLocaleString('en-US') + ') is below the deal minimum.' : (i.signal === 'strong_buy' ? 'Strong buy' : 'Buy') + ': ' + pctS(now) + ' in pre-IPO now, up to ' + pctS(after) + ' of the ' + L.private + '% limit.'
  return { amount: amount >= i.min && checks.every((c) => c.ok) ? amount : 0, reason, checks }
}
// The journal when a commitment is confirmed (a company account): the investment at cost, paid from the bank.
export function privateJournal(amount: number, fees: number): { account: string; debit: number; credit: number }[] {
  const t = r2(amount + fees)
  return [{ account: 'Investments: private securities', debit: t, credit: 0 }, { account: 'Cash at bank', debit: 0, credit: t }]
}
