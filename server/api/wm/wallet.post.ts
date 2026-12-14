// Staff: pay a naira withdrawal out through Nomba (or recheck a pending one), confirm or reject a withdrawal paid
// outside Aidi OS, or post an adjustment.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  const b = z.object({ action: z.enum(['confirm', 'reject', 'adjust', 'pay', 'recheck', 'stable_send', 'trade_send', 'ng_send']), txn_id: z.string().uuid().optional(), client_id: z.string().uuid().optional(), currency: z.enum(['NGN', 'USD']).optional(), amount: z.number().optional(), note: z.string().max(300).optional() }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Check the details.')
  const d = b.data
  // Stablecoin withdrawal: staff approve, BitGo is asked to send it (its own approvals then release it).
  if (d.action === 'stable_send') {
    if (!d.txn_id) throw apiError('invalid', 'Choose the withdrawal.')
    const out = await stableSend(d.txn_id, user.userId)
    await audit({ event, actorUserId: user.userId, action: 'wm.stable_send', objectType: 'wm_wallet', objectId: d.txn_id, detail: out })
    return { ok: true, ...out }
  }
  // Pay for trading, above the automatic limit: staff approve and the dollars move into the client's trading account.
  // Naira cash-out (Busha): staff approve, Busha prices it and BitGo sends the coins to Busha's address.
  if (d.action === 'ng_send') {
    if (!d.txn_id) throw apiError('invalid', 'Choose the request.')
    const out = await nairaOutSend(d.txn_id, user.userId)
    await audit({ event, actorUserId: user.userId, action: 'wm.naira_out_send', objectType: 'wm_wallet', objectId: d.txn_id, detail: out })
    return { ok: true, ...out }
  }
  if (d.action === 'trade_send') {
    if (!d.txn_id) throw apiError('invalid', 'Choose the request.')
    const out = await tradeFundSend(d.txn_id, user.userId)
    await audit({ event, actorUserId: user.userId, action: 'wm.trade_send', objectType: 'wm_wallet', objectId: d.txn_id, detail: out })
    return { ok: true, ...out }
  }
  if (d.action === 'pay' || d.action === 'recheck') {
    if (!d.txn_id) throw apiError('invalid', 'Choose the withdrawal.')
    let out: { state: string; message?: string }
    if (d.action === 'pay') out = await payWithdrawal(d.txn_id, user.userId)
    else {
      const ref = (await db().query<{ ref: string | null }>("SELECT detail->'payout'->>'ref' AS ref FROM wm.wallet_txns WHERE id = $1", [d.txn_id])).rows[0]?.ref
      if (!ref) throw apiError('invalid', 'This withdrawal has not been sent.')
      const q = await nombaTxnByRef(ref)
      out = q ? await settlePayout(ref, q.state, q.message) : { state: 'pending', message: 'Nomba has no answer yet.' }
    }
    await audit({ event, actorUserId: user.userId, action: 'wm.wallet_' + d.action, objectType: 'wm_wallet', objectId: d.txn_id, detail: out })
    return { ok: true, ...out }
  }
  if (d.action === 'adjust') { if (!d.client_id || !d.currency || !d.amount) throw apiError('invalid', 'Add the client, currency and amount.'); await db().query("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, source, detail, created_by) VALUES ($1,$2,'adjustment',$3,'confirmed','staff',$4,$5)", [d.client_id, d.currency, d.amount, JSON.stringify({ note: d.note ?? null }), user.userId]) }
  else await db().query("UPDATE wm.wallet_txns SET status = $2, detail = detail || jsonb_build_object('handled_by', $3::text, 'note', $4::text) WHERE id = $1 AND status = 'requested' AND NOT (detail ? 'bitgo') AND NOT (detail ? 'payout')", [d.txn_id, d.action === 'confirm' ? 'confirmed' : 'rejected', user.userId, d.note ?? null])
  await audit({ event, actorUserId: user.userId, action: 'wm.wallet_' + d.action, objectType: 'wm_wallet', objectId: d.txn_id ?? d.client_id })
  return { ok: true }
})
