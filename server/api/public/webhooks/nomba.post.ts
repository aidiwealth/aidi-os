// Nomba events. payment_success on a naira account number credits, once, the wealth client's wallet (Aidi) or the
// company's wallet (Finvry) that owns that number. Signed with HMAC-SHA256 (signature key, NUXT_NOMBA_WEBHOOK_KEY);
// unsigned or wrongly signed events are recorded and refused. Payout events are recorded for the payouts step.
export default defineEventHandler(async (event) => {
  const raw = (await readRawBody(event, 'utf8')) ?? ''
  let body: any = {}
  try { body = raw ? JSON.parse(raw) : {} } catch { return { ok: false, ignored: 'not json' } }
  const verified = nombaSignatureOk(body, getRequestHeader(event, 'nomba-timestamp') ?? '', getRequestHeader(event, 'nomba-signature') ?? getRequestHeader(event, 'nomba-sig-value') ?? '')
  const t = body?.data?.transaction ?? {}, c = body?.data?.customer ?? {}
  await asPlatform(() => db().query('INSERT INTO wm.provider_events (provider, event, reference, payload, verified) VALUES ($1,$2,$3,$4,$5)', ['nomba', body?.event_type ?? null, t.transactionId ?? body?.requestId ?? null, raw ? raw.slice(0, 20000) : '{}', verified]))
  // Unsigned or wrongly signed: recorded, never acted on. Answered with 200 so Nomba's "does it answer" check when
  // saving the webhook passes; nothing is credited without a valid signature.
  if (!verified) { if (body?.event_type) slack('critical.webhook', 'Nomba event ignored: ' + ((useRuntimeConfig() as unknown as Record<string, string>).nombaWebhookKey ? 'bad signature' : 'no signature key set (NUXT_NOMBA_WEBHOOK_KEY)'), [['Event', String(body.event_type)]]); return { ok: false, ignored: 'unsigned' } }
  // Withdrawals paid through Nomba: success confirms, failure or refund rejects (the money stays in the wallet).
  if (['payout_success', 'payout_failed', 'payout_refund'].includes(body.event_type)) {
    const ref = String(t.merchantTxRef ?? body?.data?.merchantTxRef ?? '')
    if (ref.startsWith('aw')) await settlePayout(ref, body.event_type === 'payout_success' ? 'SUCCESS' : 'FAILED', t.responseMessage ?? t.gatewayMessage ?? (body.event_type === 'payout_refund' ? 'Refunded by the bank' : null))
    return { ok: true }
  }
  if (body.event_type !== 'payment_success') return { ok: true }
  const number = String(t.aliasAccountNumber ?? '').trim(), amount = Number(t.transactionAmount ?? t.amount ?? 0), tx = String(t.transactionId ?? '')
  if (!number || !(amount > 0) || !tx) return { ok: true }
  const who = { sender: c.senderName ?? null, bank: c.bankName ?? null, fee: Number(t.fee ?? 0) || 0, session: t.sessionId ?? null }
  // Aidi wealth client
  const va = (await asPlatform(() => db().query<{ client_id: string; organization_id: string }>("SELECT client_id, organization_id FROM wm.virtual_accounts WHERE account_number = $1 AND provider = 'nomba'", [number]))).rows[0]
  if (va) {
    const r = await asPlatform(() => db().query("INSERT INTO wm.wallet_txns (organization_id, client_id, currency, kind, amount, status, reference, source, detail) VALUES ($1,$2,'NGN','deposit',$3,'confirmed',$4,'nomba',$5) ON CONFLICT (reference) DO NOTHING",
      [va.organization_id, va.client_id, amount, 'nomba:' + tx, JSON.stringify(who)]))
    if (r.rowCount) wmAlert(va.client_id, 'received ₦' + amount.toLocaleString('en-US') + ' into their wallet', [['From', String(who.sender ?? '—')]])
    return { ok: true }
  }
  // Finvry company
  const co = (await asPlatform(() => db().query<{ organization_id: string }>("SELECT organization_id FROM wallet.virtual_accounts WHERE account_number = $1 AND provider = 'nomba'", [number]))).rows[0]
  if (co) {
    try {
      await postLedger(co.organization_id, 'credit', Math.round(amount * 100), 'topup', 'Bank transfer', { reference: 'nomba:' + tx })
      await completePendingPlan(co.organization_id)
      slack('finvry.payment', (await orgName(co.organization_id)) + ' paid ₦' + amount.toLocaleString('en-US') + ' by bank transfer (Nomba)')
    } catch (err) { if (!String((err as Error).message).includes('duplicate')) { slack('critical.webhook', 'A Nomba transfer could not be credited', [['Reference', tx], ['Error', (err as Error).message]]); throw err } }
    return { ok: true }
  }
  slack('critical.webhook', 'Nomba payment to an account number Aidi OS does not know', [['Account', number], ['Amount', '₦' + amount.toLocaleString('en-US')], ['Reference', tx]])
  return { ok: true }
})
