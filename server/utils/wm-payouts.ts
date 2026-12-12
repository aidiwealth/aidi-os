// Paying a wealth client's naira withdrawal out through Nomba, once. The request is locked before the transfer so a
// double click or two staff can never pay it twice; Nomba's answer (or its webhook, or a recheck) settles it:
// paid → confirmed, failed → rejected (the money stays in the wallet), pending → waits.
export async function payWithdrawal(txnId: string, by: string | null): Promise<{ state: 'paid' | 'pending' | 'failed'; message?: string }> {
  const ref = 'aw' + txnId.replace(/-/g, '')
  const t = (await db().query<{ amount: string; currency: string; detail: { bank?: { code: string; name: string; number: string; account_name: string } } }>(
    `UPDATE wm.wallet_txns SET detail = detail || jsonb_build_object('payout', jsonb_build_object('provider', 'nomba', 'ref', $2::text, 'state', 'sending', 'by', $3::text, 'at', now()))
      WHERE id = $1 AND kind = 'withdrawal' AND status = 'requested' AND currency = 'NGN' AND NOT (detail ? 'payout') AND detail ? 'bank' RETURNING amount, currency, detail`, [txnId, ref, by])).rows[0]
  if (!t) throw apiError('invalid', 'This withdrawal is already being paid, or has no bank account on it.', 409)
  const b = t.detail.bank!
  let r: { state: 'SUCCESS' | 'PENDING' | 'FAILED'; id: string | null }
  try { r = await nombaTransfer({ amount: Number(t.amount), accountNumber: b.number, accountName: b.account_name, bankCode: b.code, ref, narration: 'Aidi wallet withdrawal' }) }
  catch (e) {
    // Not sent (or unknown): check with Nomba before allowing another try, so a timeout never becomes a double payment.
    const q = await nombaTxnByRef(ref)
    if (q && q.state !== 'FAILED') return settlePayout(ref, q.state, q.message)
    await db().query("UPDATE wm.wallet_txns SET detail = detail - 'payout' || jsonb_build_object('payout_error', $2::text) WHERE id = $1", [txnId, (e as Error).message.slice(0, 300)])
    throw e
  }
  await db().query("UPDATE wm.wallet_txns SET detail = jsonb_set(detail, '{payout,nomba_id}', to_jsonb($2::text)) WHERE id = $1", [txnId, r.id ?? ''])
  return settlePayout(ref, r.state, null)
}
export async function settlePayout(ref: string, state: 'SUCCESS' | 'PENDING' | 'FAILED', message: string | null): Promise<{ state: 'paid' | 'pending' | 'failed'; message?: string }> {
  const st = state === 'SUCCESS' ? 'paid' : state === 'FAILED' ? 'failed' : 'pending'
  const row = (await asPlatform(() => db().query<{ id: string; client_id: string; amount: string }>(
    `UPDATE wm.wallet_txns SET status = CASE WHEN $2 = 'paid' THEN 'confirmed' WHEN $2 = 'failed' THEN 'rejected' ELSE status END,
       detail = jsonb_set(detail, '{payout}', (detail->'payout') || jsonb_build_object('state', $2::text, 'message', $3::text, 'settled_at', now()))
     WHERE detail->'payout'->>'ref' = $1 AND status = 'requested' RETURNING id, client_id, amount`, [ref, st, message]))).rows[0]
  if (row && st !== 'pending') wmAlert(row.client_id, (st === 'paid' ? 'was paid ₦' : 'withdrawal FAILED for ₦') + Number(row.amount).toLocaleString('en-US') + (st === 'paid' ? ' (Nomba)' : ''), message ? [['Reason', message]] : [])
  return { state: st, ...(message ? { message } : {}) }
}
