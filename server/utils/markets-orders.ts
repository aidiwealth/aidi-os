// Public markets: approved trades on Alpaca accounts (execution 'alpaca', with the Alpaca account id) go to Alpaca as
// limit orders by API. Each run of the markets job checks those orders: a filled order comes back as a fill waiting
// to be confirmed (as with a manual broker, nothing reaches holdings, cash or the books until someone confirms it);
// a cancelled, expired or rejected order closes the ticket. If Alpaca cannot be reached or refuses the order, the
// ticket stays open with the reason, to be placed by hand.
import type { MarketAccount } from './markets-trading'

const cryptoSym = (s: string) => s + '/USD'
export async function sendOrder(a: MarketAccount, p: { id: string; symbol: string; side: string; qty: number; limit_price: number }): Promise<{ sent: boolean; error?: string }> {
  if (a.execution !== 'alpaca') return { sent: false }
  const fail = async (error: string) => { await db().query('UPDATE markets.proposals SET broker_error = $2 WHERE id = $1', [p.id, error.slice(0, 500)]); return { sent: false, error } }
  if (!alpacaReady()) return fail('Alpaca is not connected (its keys are not set in the server settings). Place it in Alpaca and enter the fill here.')
  if (!a.external_id) return fail('This account has no Alpaca account id. Add it on the account, or place it in Alpaca and enter the fill here.')
  const i = await marketInstrument(p.symbol)
  const crypto = i?.kind === 'crypto'
  try {
    const o = await alpaca<{ id: string; status: string }>(`/v1/trading/accounts/${encodeURIComponent(a.external_id)}/orders`, 'POST', {
      symbol: crypto ? cryptoSym(p.symbol) : p.symbol, qty: String(p.qty), side: p.side, type: 'limit', limit_price: String(p.limit_price),
      time_in_force: crypto ? 'gtc' : 'day', client_order_id: p.id })
    await db().query('UPDATE markets.proposals SET broker_order_id = $2, broker_status = $3, broker_error = NULL WHERE id = $1', [p.id, o.id, o.status])
    return { sent: true }
  } catch (e) { return fail('Alpaca did not take the order: ' + (e as Error).message) }
}
export async function cancelOrder(a: MarketAccount, orderId: string | null) {
  if (!orderId || a.execution !== 'alpaca' || !a.external_id || !alpacaReady()) return
  await alpaca(`/v1/trading/accounts/${encodeURIComponent(a.external_id)}/orders/${encodeURIComponent(orderId)}`, 'DELETE').catch(() => {})
}
// Check every open Alpaca order in this workspace; returns how many fills came back.
export async function syncOrders(): Promise<number> {
  if (!alpacaReady()) return 0
  const open = (await db().query<{ id: string; account_id: string; symbol: string; side: 'buy' | 'sell'; broker_order_id: string }>(
    "SELECT id, account_id, symbol, side, broker_order_id FROM markets.proposals WHERE status = 'ticket' AND broker_order_id IS NOT NULL")).rows
  let n = 0
  for (const p of open) {
    try {
      const a = await marketAccount(p.account_id)
      if (!a.external_id) continue
      const o = await alpaca<{ status: string; filled_qty: string; filled_avg_price: string | null; filled_at: string | null }>(`/v1/trading/accounts/${encodeURIComponent(a.external_id)}/orders/${encodeURIComponent(p.broker_order_id)}`)
      await db().query('UPDATE markets.proposals SET broker_status = $2 WHERE id = $1', [p.id, o.status])
      const qty = Number(o.filled_qty), price = Number(o.filled_avg_price)
      const done = ['filled', 'canceled', 'expired', 'rejected', 'done_for_day'].includes(o.status)
      if (o.status === 'filled' || (done && qty > 0)) {
        const has = await db().query('SELECT 1 FROM markets.fills WHERE proposal_id = $1', [p.id])
        if (!has.rowCount && qty > 0 && price > 0) {
          await db().query("INSERT INTO markets.fills (account_id, proposal_id, symbol, side, qty, price, fees, filled_at, source, note) VALUES ($1,$2,$3,$4,$5,$6,0,$7,'alpaca',$8)",
            [a.id, p.id, p.symbol, p.side, qty, price, o.filled_at ?? new Date().toISOString(), o.status === 'filled' ? 'Filled at Alpaca' : 'Part filled at Alpaca (' + o.status + ')'])
          n++
        }
      } else if (done) await db().query("UPDATE markets.proposals SET status = 'cancelled', decision_note = coalesce(decision_note, $2) WHERE id = $1 AND status = 'ticket'", [p.id, 'Alpaca: order ' + o.status])
    } catch (e) { console.error('[markets] order ' + p.id, (e as Error).message) }
  }
  return n
}
