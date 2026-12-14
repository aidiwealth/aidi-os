// Juicyway webhooks: a US dollar payout for a Nigerian client (ng-usd.ts) completed or failed. Checked with the
// checksum (business ID as the key); the payout is matched by our reference "aidi-<wallet txn id>".
export default defineEventHandler(async (event) => {
  const body = await readBody<{ event?: string; data?: Record<string, any>; checksum?: string }>(event)
  if (!juicywayChecksumOk(body ?? {})) { console.log('[juicyway] webhook with a bad checksum ignored'); throw apiError('invalid', 'Bad checksum', 401) }
  const d = body.data ?? {}
  const ref = String(d.reference ?? ''), m = /^aidi-([0-9a-f-]{36})$/.exec(ref)
  if (!m || String(d.type ?? 'payout') !== 'payout') return { ok: true }
  const status = String(d.status ?? '').toLowerCase()
  const to = ['success', 'successful', 'completed', 'succeeded'].includes(status) ? 'confirmed' : ['failed', 'reversed', 'cancelled', 'canceled', 'rejected'].includes(status) ? 'rejected' : null
  if (!to) return { ok: true }
  await asPlatform(async () => {
    const t = (await db().query<{ client_id: string; amount: string }>("UPDATE wm.wallet_txns SET status = $2, detail = jsonb_set(detail, '{usd_payout,state}', to_jsonb($3::text)) WHERE id = $1 AND source = 'juicyway' AND status = 'requested' RETURNING client_id, amount", [m[1], to, status])).rows[0]
    if (t && to === 'rejected') wmAlert(t.client_id, 'a US dollar payout of ' + Number(t.amount).toLocaleString('en-US') + ' failed at Juicyway; the USDC is back in their balance', [['Status', status]])
  })
  return { ok: true }
})
