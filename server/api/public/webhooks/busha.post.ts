// Busha events (trades and transfers). Logged; a completed or failed trade updates the matching holding's status note.
// Needs NUXT_BUSHA_WEBHOOK_SECRET: without it every event is refused; with it the HMAC-SHA256 of the raw body must match.
import { createHmac, timingSafeEqual } from 'node:crypto'
export default defineEventHandler(async (event) => {
  const raw = (await readRawBody(event, 'utf8')) ?? ''
  let body: { event?: string; type?: string; data?: Record<string, any> } = {}
  try { body = JSON.parse(raw) } catch { throw apiError('invalid', 'Bad payload', 400) }
  const secret = (useRuntimeConfig() as unknown as Record<string, string>).bushaWebhookSecret
  const sig = getRequestHeader(event, 'x-bu-signature') ?? getRequestHeader(event, 'x-busha-signature') ?? getRequestHeader(event, 'signature') ?? ''
  if (!secret) throw apiError('forbidden', 'Webhook not configured', 403)
  let verified = false
  // Busha signs with HMAC-SHA256 of the raw body, sent base64 (older setups: hex); either is accepted.
  if (secret && sig) { const mac = createHmac('sha256', secret).update(raw).digest(); for (const h of [mac.toString('base64'), mac.toString('hex')]) if (h.length === sig.length && timingSafeEqual(Buffer.from(h), Buffer.from(sig))) verified = true }
  const ref = body.data?.id ?? body.data?.reference ?? null, ev = body.event ?? body.type ?? null
  await asPlatform(() => db().query('INSERT INTO wm.provider_events (provider, event, reference, payload, verified) VALUES ($1,$2,$3,$4,$5)', ['busha', ev, ref, raw.slice(0, 20000), verified]))
  if (!verified) throw apiError('forbidden', 'Bad signature', 401)
  // Naira in and out (coins kept in BitGo): move the matching deposit or cash-out on.
  if (ref && body.data?.status && String(ev ?? '').startsWith('transfer')) await asPlatform(() => bushaApply(String(ref), String(body.data!.status), body.data!))
  if (ref && body.data?.status) await asPlatform(() => db().query("UPDATE wealth.holdings SET meta = meta || jsonb_build_object('busha_status', $2::text), updated_at = now() WHERE meta->>'busha_ref' = $1", [String(ref), String(body.data!.status)]))
  return { ok: true }
})
