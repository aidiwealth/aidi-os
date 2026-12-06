// Stripe events: a checkout or renewal charge succeeded or failed. Wallet top-ups (wt_), Client Services invoices
// (cs_) and Aidi Wealth fees (wm_) are credited only once the money is confirmed: a completed Checkout that is paid
// (cards), or the later "async payment succeeded" / "payment intent succeeded" for a bank debit that settles days
// later. A completed but unpaid Checkout credits nothing; if the debit then fails, the payment is marked failed.
export default defineEventHandler(async (event) => {
  const raw = (await readRawBody(event, 'utf8')) ?? ''
  if (!stripeSignatureOk(raw, getRequestHeader(event, 'stripe-signature') ?? '')) { slack('critical.webhook', 'Stripe webhook rejected: bad signature'); throw apiError('forbidden', 'Bad signature', 400) }
  const ev = JSON.parse(raw) as { type: string; data: { object: { metadata?: { reference?: string }; payment_intent?: string; payment_status?: string; last_payment_error?: { message?: string } } } }
  const o = ev.data.object, ref = o.metadata?.reference
  if (!ref) return { ok: true }
  const paid = (ev.type === 'checkout.session.completed' && o.payment_status === 'paid') || ev.type === 'checkout.session.async_payment_succeeded' || ev.type === 'payment_intent.succeeded'
  const failed = ev.type === 'checkout.session.async_payment_failed' || ev.type === 'payment_intent.payment_failed'
  if (ref.startsWith('wt_') || ref.startsWith('cs_') || ref.startsWith('wm_')) {
    if (paid) {
      if (ref.startsWith('wt_')) await walletTopupSucceeded(ref, o.payment_intent ? await stripeCard(o.payment_intent).catch(() => ({})) : {})
      else if (ref.startsWith('cs_')) await csPaymentSucceeded(ref)
      else await wmPaymentSucceeded(ref)
    } else if (failed) await deferredPaymentFailed(ref, o.last_payment_error?.message ?? 'The bank payment failed')
    else if (ev.type === 'checkout.session.completed') slack('finvry.payment', 'A bank payment is on its way (not credited until it clears)', [['Reference', ref]])
    return { ok: true }
  }
  if (ev.type === 'checkout.session.completed' && o.payment_status === 'paid') await recordSuccess(ref, o.payment_intent ? await stripeCard(o.payment_intent) : {})
  else if (ev.type === 'payment_intent.succeeded') await recordSuccess(ref)
  else if (ev.type === 'payment_intent.payment_failed') await recordFailure(ref, o.last_payment_error?.message ?? 'Payment failed')
  return { ok: true }
})

// A wallet top-up, service invoice payment or wealth fee whose bank payment failed: nothing was credited (it waits for
// the money), so it is only marked failed. One that already succeeded is left alone.
async function deferredPaymentFailed(ref: string, why: string) {
  await asPlatform(async () => {
    if (ref.startsWith('wt_')) await db().query("UPDATE wallet.topups SET status = 'failed', completed_at = now() WHERE reference = $1 AND status = 'pending'", [ref])
    else if (ref.startsWith('cs_')) await db().query("UPDATE services.invoice_payments SET status = 'failed', completed_at = now() WHERE reference = $1 AND status = 'pending'", [ref])
  })
  slack('finvry.payment', 'A bank payment failed; nothing was credited', [['Reference', ref], ['Why', why.slice(0, 200)]])
}
