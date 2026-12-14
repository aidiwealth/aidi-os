// Pay for trading from money already with Aidi: stablecoins (USDT/USDC at $1), the US dollar wallet, or naira
// (bought as USDT through Busha at a locked price first). The client's balance is taken off here and the same amount
// in dollars is moved into their trading account from Aidi's own trading account (an Alpaca cash journal). Up to the
// amount set in Wealth → Settings it goes straight through; above it, staff approve it (client → Accounts).
// Aidi keeps the coins or dollars taken off; they are Aidi's own and refill Aidi's trading account.
import type { Stable } from '~/server/utils/stable'

export type FundSrc = Stable | 'USD' | 'NGN'
export const FUND_SOURCES: FundSrc[] = ['USDT', 'USDC', 'USD', 'NGN']
const quotes = new Map<string, { clientId: string; src: FundSrc; pay: number; usd: number; fee: number; busha?: string; exp: number }>()
export const firmAccount = () => String((useRuntimeConfig() as unknown as Record<string, string>).alpacaFirmAccountId || '')
const round2 = (v: number) => Math.floor(v * 100) / 100

export async function tradeFundQuote(clientId: string, src: FundSrc, amount: number, feePct: number) {
  if (!(amount > 0)) throw apiError('invalid', 'Enter an amount.')
  if (!firmAccount()) throw apiError('off', 'Paying from your balance is not set up yet.', 400)
  let pay = amount, usd: number, busha: string | undefined
  if (src === 'NGN') {
    if (amount > await walletAvailable(clientId, 'NGN')) throw apiError('invalid', 'That is more than your available naira.')
    const q = await stableQuote(clientId, 'buy', 'USDT', amount); busha = q.token; usd = q.get; pay = q.pay
  } else {
    if (amount > await walletAvailable(clientId, src)) throw apiError('invalid', 'That is more than your available ' + src + '.')
    usd = amount
  }
  const fee = round2(usd * (Math.max(0, feePct) / 100)), net = round2(usd - fee)
  if (!(net >= 1)) throw apiError('invalid', 'The amount is too small. The minimum is $1.')
  const token = randomToken().slice(0, 24), life = src === 'NGN' ? 30_000 : 120_000
  for (const [k, v] of quotes) if (v.exp < Date.now()) quotes.delete(k)
  quotes.set(token, { clientId, src, pay, usd: net, fee, busha, exp: Date.now() + life })
  return { token, src, pay, usd: net, fee, rate: src === 'NGN' ? pay / (net + fee) : 1, expires_at: new Date(Date.now() + life).toISOString() }
}

// Confirm: take the balance off, then move the dollars in (or leave it for staff above the automatic limit).
export async function tradeFundConfirm(clientId: string, token: string, userId: string, autoMax: number, stableDaily: number) {
  const q = quotes.get(token)
  if (!q || q.clientId !== clientId || q.exp < Date.now()) { quotes.delete(token); throw apiError('invalid', 'That price has expired. Get a new one.') }
  quotes.delete(token)
  const acc = (await providerRow(clientId, 'alpaca'))?.external_id
  if (!acc) throw apiError('invalid', 'Open your trading account first.')
  // Naira: buy the USDT first (at the locked price); it is then paid in like any USDT.
  let src: FundSrc = q.src, pay = q.pay
  if (q.src === 'NGN') { const c = await stableConvert(clientId, q.busha!, userId, stableDaily); src = 'USDT'; pay = Number(c.received ?? q.usd + q.fee) }
  if (pay > await walletAvailable(clientId, src)) throw apiError('invalid', 'That is more than your available ' + src + '.')
  const auto = autoMax > 0 && q.usd <= autoMax
  const detail = { trade: { to: 'alpaca', account: acc, usd: q.usd, fee: q.fee, from: q.src, ...(q.src === 'NGN' ? { naira: q.pay } : {}) } }
  const row = (await db().query<{ id: string }>("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, source, detail, created_by) VALUES ($1,$2,'withdrawal',$3,'requested','trading',$4,$5) RETURNING id", [clientId, src, pay, JSON.stringify(detail), userId])).rows[0]!
  if (!auto) { wmAlert(clientId, 'asked to move ' + q.usd.toLocaleString('en-US', { style: 'currency', currency: 'USD' }) + ' into trading from ' + q.src, [['Action', 'Approve in Wealth → client → Accounts (Move to trading)']]); return { id: row.id, state: 'review', usd: q.usd } }
  return { id: row.id, ...(await tradeFundSend(row.id, userId)), usd: q.usd }
}

// Move the dollars into the client's trading account (also used by staff to approve one waiting).
export async function tradeFundSend(txnId: string, by: string) {
  if (!firmAccount()) throw apiError('off', 'Set NUXT_ALPACA_FIRM_ACCOUNT_ID (Aidi\'s own Alpaca account) first.', 400)
  const t = (await db().query<{ client_id: string; detail: Record<string, any> }>(
    "UPDATE wm.wallet_txns SET detail = detail || jsonb_build_object('journal', jsonb_build_object('state', 'sending', 'by', $2::text)) WHERE id = $1 AND status = 'requested' AND detail ? 'trade' AND NOT (detail ? 'journal') RETURNING client_id, detail", [txnId, by])).rows[0]
  if (!t) throw apiError('invalid', 'This has already been handled.', 409)
  const usd = Number(t.detail.trade.usd)
  try {
    const j = await alpaca('/v1/journals', 'POST', { from_account: firmAccount(), to_account: t.detail.trade.account, entry_type: 'JNLC', amount: usd.toFixed(2), description: 'Aidi: paid from ' + t.detail.trade.from + ' balance' })
    await db().query("UPDATE wm.wallet_txns SET status = 'confirmed', reference = $2, detail = detail || jsonb_build_object('journal', $3::jsonb, 'handled_by', $4::text) WHERE id = $1", [txnId, 'journal:' + j.id, JSON.stringify({ id: j.id, status: j.status }), by])
    return { state: 'sent', journal: j.id, status: j.status }
  } catch (e) {
    await db().query("UPDATE wm.wallet_txns SET detail = (detail - 'journal') || jsonb_build_object('journal_error', $2::text) WHERE id = $1", [txnId, String((e as Error).message ?? e).slice(0, 300)])
    console.error('[trade-fund] journal failed', txnId, (e as Error).message)
    throw apiError('alpaca_error', 'Alpaca did not accept the transfer: ' + String((e as Error).message ?? e).slice(0, 160), 502)
  }
}

// What the client can pay from, for the Trading tab and the Stablecoins tab.
export async function tradeFundView(clientId: string, cfg: { trade_fund?: boolean; trade_fund_fee?: number; trade_fund_auto?: number }, alpacaOn: boolean) {
  const acc = await providerRow(clientId, 'alpaca')
  const on = !!cfg.trade_fund && alpacaOn && !!firmAccount()
  if (!on) return { on: false }
  const balances: Record<string, number> = {}
  for (const s of FUND_SOURCES) { const v = await walletAvailable(clientId, s); if (v > 0 || s === 'USDT' || s === 'USDC') balances[s] = Math.floor(Math.max(0, v) * 100) / 100 }
  return { on: true, open: !!acc?.external_id && ['ACTIVE', 'APPROVED'].includes(String(acc.status ?? '').toUpperCase()), fee: Number(cfg.trade_fund_fee ?? 0), auto: Number(cfg.trade_fund_auto ?? 0), balances }
}
