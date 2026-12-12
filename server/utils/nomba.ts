// Nomba (Nigeria): naira virtual accounts, transfers and (later) conversion, on Aidi Technology Limited's business
// account. Keys are server settings only, never in the database or code:
//   NUXT_NOMBA_CLIENT_ID, NUXT_NOMBA_CLIENT_SECRET, NUXT_NOMBA_ACCOUNT_ID (the parent accountId),
//   NUXT_NOMBA_ENV (sandbox | live; sandbox unless set to live), NUXT_NOMBA_WEBHOOK_KEY (signature key set on the
//   Nomba dashboard). Webhook URL to set on Nomba: https://app.theaidigroup.com/api/public/webhooks/nomba
import { createHmac, timingSafeEqual } from 'node:crypto'
const rc = () => useRuntimeConfig() as unknown as Record<string, string>
export const nombaReady = () => !!(rc().nombaClientId && rc().nombaClientSecret && rc().nombaAccountId)
export const nombaLive = () => rc().nombaEnv === 'live'
const base = () => (nombaLive() ? 'https://api.nomba.com' : 'https://sandbox.nomba.com')
let tok: { token: string; exp: number } | null = null
async function token(): Promise<string> {
  if (tok && tok.exp > Date.now() + 60_000) return tok.token
  const res = await fetch(base() + '/v1/auth/token/issue', { method: 'POST', headers: { accountId: rc().nombaAccountId, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ grant_type: 'client_credentials', client_id: rc().nombaClientId, client_secret: rc().nombaClientSecret }), signal: AbortSignal.timeout(20000) })
  const j = await res.json().catch(() => ({})) as { code?: string; description?: string; data?: { access_token?: string; expiresAt?: string } }
  if (!res.ok || !j.data?.access_token) throw apiError('nomba_error', 'Nomba sign-in failed: ' + (j.description ?? 'HTTP ' + res.status), 502)
  const exp = j.data.expiresAt ? Date.parse(j.data.expiresAt) : NaN
  tok = { token: j.data.access_token, exp: Number.isFinite(exp) ? exp : Date.now() + 25 * 60_000 }
  return tok.token
}
export async function nomba<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  if (!nombaReady()) throw apiError('nomba_off', 'Nomba keys are not set on the server.', 503)
  const go = async () => fetch(base() + path, { method, headers: { accountId: rc().nombaAccountId, authorization: 'Bearer ' + await token(), 'content-type': 'application/json', accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) })
  let res = await go()
  if (res.status === 401) { tok = null; res = await go() }
  const text = await res.text(); let j: any = {}; try { j = text ? JSON.parse(text) : {} } catch { j = { description: text.slice(0, 200) } }
  if (!res.ok) throw apiError('nomba_error', 'Nomba: ' + (j.description ?? j.message ?? 'HTTP ' + res.status), res.status === 429 ? 429 : 502)
  return j as T
}
// A naira account number in a person's or company's name. accountRef identifies it in payment webhooks; BVN or NIN
// is the holder's (without one, Nomba uses the business's own BVN). Names must be 8–64 characters.
export interface NombaVa { accountHolderId?: string; accountRef: string; accountName: string; bankName: string; bankAccountNumber: string; bankAccountName: string; currency?: string }
export async function nombaVirtualAccount(o: { ref: string; name: string; bvn?: string | null; nin?: string | null }): Promise<NombaVa> {
  let name = o.name.replace(/\s+/g, ' ').trim().slice(0, 64)
  if (name.length < 8) name = (name + ' Aidi').padEnd(8, '.').slice(0, 64)
  const ref = o.ref.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64).padEnd(16, '0')
  const body: Record<string, unknown> = { accountRef: ref, accountName: name, callbackUrl: brands().aidi.url + '/api/public/webhooks/nomba' }
  if (o.bvn) body.bvn = o.bvn
  if (o.nin) body.nin = o.nin
  const r = await nomba<{ code?: string; description?: string; data?: NombaVa }>('/v1/accounts/virtual', 'POST', body)
  if (!r.data?.bankAccountNumber) throw apiError('nomba_error', 'Nomba did not return an account number: ' + (r.description ?? 'unknown error'), 502)
  return r.data
}
// The parent account's balance (connection check for admins).
export async function nombaBalance(): Promise<{ amount: number; currency: string } | null> {
  const r = await nomba<{ data?: { amount?: number | string; currency?: string } }>('/v1/accounts/balance')
  return r.data ? { amount: Number(r.data.amount ?? 0), currency: r.data.currency ?? 'NGN' } : null
}
// Webhook signature: HMAC-SHA256 (base64) of event_type:requestId:userId:walletId:transactionId:type:time:responseCode
// :nomba-timestamp, keyed with the signature key from the Nomba dashboard.
export function nombaSignatureOk(body: any, timestamp: string, signature: string): boolean {
  const key = rc().nombaWebhookKey
  if (!key || !signature) return false
  const t = body?.data?.transaction ?? {}, m = body?.data?.merchant ?? {}
  const code = t.responseCode == null || t.responseCode === 'null' ? '' : String(t.responseCode)
  const s = [body?.event_type ?? '', body?.requestId ?? body?.request_id ?? '', m.userId ?? '', m.walletId ?? '', t.transactionId ?? '', t.type ?? '', t.time ?? '', code, timestamp].join(':')
  const want = createHmac('sha256', key).update(s).digest('base64')
  const a = Buffer.from(want.toLowerCase()), b = Buffer.from(signature.trim().toLowerCase())
  return a.length === b.length && timingSafeEqual(a, b)
}
// Banks (cached a day; codes rarely change), account-name lookup, transfers out, and transfer status.
let banksCache: { at: number; list: { code: string; name: string }[] } | null = null
export async function nombaBanks(): Promise<{ code: string; name: string }[]> {
  if (banksCache && Date.now() - banksCache.at < 86400_000) return banksCache.list
  const r = await nomba<{ data?: { code: string; name: string }[] }>('/v1/transfers/banks')
  banksCache = { at: Date.now(), list: (r.data ?? []).map((b) => ({ code: b.code, name: b.name })).sort((a, b) => a.name.localeCompare(b.name)) }
  return banksCache.list
}
export async function nombaLookup(accountNumber: string, bankCode: string): Promise<string> {
  const r = await nomba<{ data?: { accountName?: string } }>('/v1/transfers/bank/lookup', 'POST', { accountNumber, bankCode })
  if (!r.data?.accountName) throw apiError('invalid', 'That account number was not found at this bank.')
  return r.data.accountName
}
export interface NombaPayout { amount: number; accountNumber: string; accountName: string; bankCode: string; ref: string; narration?: string; senderName?: string }
// 'SUCCESS' (paid), 'PENDING' (accepted; the webhook or a requery settles it) or 'FAILED'.
export function nombaState(s: string | undefined): 'SUCCESS' | 'PENDING' | 'FAILED' {
  const x = String(s ?? '').toUpperCase()
  return x === 'SUCCESS' ? 'SUCCESS' : ['REFUND', 'CANCELLED', 'PAYMENT_FAILED', 'REVERSED_BY_VENDOR', 'FAILED'].includes(x) ? 'FAILED' : 'PENDING'
}
export async function nombaTransfer(p: NombaPayout): Promise<{ state: 'SUCCESS' | 'PENDING' | 'FAILED'; id: string | null }> {
  const r = await nomba<{ data?: { id?: string; status?: string } }>('/v2/transfers/bank', 'POST', { amount: Math.round(p.amount * 100) / 100, accountNumber: p.accountNumber, accountName: p.accountName.slice(0, 100), bankCode: p.bankCode, merchantTxRef: p.ref, senderName: (p.senderName ?? 'Aidi').slice(0, 60), narration: (p.narration ?? 'Aidi withdrawal').slice(0, 60) })
  return { state: nombaState(r.data?.status), id: r.data?.id ?? null }
}
export async function nombaTxnByRef(ref: string): Promise<{ state: 'SUCCESS' | 'PENDING' | 'FAILED'; message: string | null } | null> {
  try { const r = await nomba<{ data?: { status?: string; gatewayMessage?: string } }>('/v1/transactions/accounts/single?merchantTxRef=' + encodeURIComponent(ref)); return r.data ? { state: nombaState(r.data.status), message: r.data.gatewayMessage ?? null } : null } catch { return null }
}
