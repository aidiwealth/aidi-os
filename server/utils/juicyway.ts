import { createHmac, timingSafeEqual } from 'node:crypto'
// Juicyway (juicyway.com): the backup for Nigerian clients' US dollar payouts. Aidi Technology Limited's own Juicyway
// account pays the client's saved US bank (a Juicyway beneficiary) from its US dollar balance; the client's USDC in
// the pooled ledger is debited at the same time. Aidi keeps that dollar balance topped up from the BitGo vaults.
// Keys: NUXT_JUICYWAY_API_KEY, NUXT_JUICYWAY_ENV (sandbox | production) and NUXT_JUICYWAY_BUSINESS_ID (signs webhooks).
// Every call is logged as [juicyway].
const rc = () => useRuntimeConfig() as unknown as Record<string, string>
export const juicywayReady = () => !!rc().juicywayApiKey
const base = () => (rc().juicywayEnv === 'production' ? 'https://api.spendjuice.com' : 'https://api-sandbox.spendjuice.com')

export async function juicyway<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  if (!juicywayReady()) throw apiError('juicyway_off', 'Juicyway keys are not set on the server.', 503)
  const t0 = Date.now()
  let res: Response
  try { res = await fetch(base() + path, { method, headers: { authorization: rc().juicywayApiKey!, 'content-type': 'application/json', accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(25000) }) }
  catch (e) { console.log('[juicyway]', method, path, 'no answer', (e as Error).message); throw apiError('juicyway_error', 'Juicyway did not answer. Try again in a moment.', 504) }
  const txt = await res.text(); let j: any = {}; try { j = txt ? JSON.parse(txt) : {} } catch { j = { message: txt.slice(0, 200) } }
  console.log('[juicyway]', method, path.replace(/[0-9a-f-]{20,}/g, '…'), res.status, Date.now() - t0 + 'ms', res.ok ? '' : txt.slice(0, 300))
  if (!res.ok) throw apiError('juicyway_error', 'Juicyway: ' + String(j.message ?? j.error?.message ?? j.error ?? ('HTTP ' + res.status)).slice(0, 200), 502)
  return (j.data ?? j) as T
}

// A US bank as a Juicyway beneficiary (ACH or wire).
export async function juicywayBeneficiary(b: { owner: string; bank: string; routing: string; account: string; type: 'checking' | 'savings'; street: string; city: string; state: string; zip: string }, rail: 'ach' | 'wire') {
  const r = await juicyway<{ id: string }>('/beneficiaries', 'POST', {
    type: 'bank_account', currency: 'USD', rail, routing_number: b.routing, account_number: b.account, account_name: b.owner, account_type: b.type, bank_name: b.bank,
    address: { line1: b.street, city: b.city, state: b.state.toUpperCase().slice(0, 2), country: 'US', zip_code: b.zip },
    bank_address: { line1: b.bank, city: b.city, state: b.state.toUpperCase().slice(0, 2), country: 'US', zip_code: b.zip }
  })
  if (!r?.id) throw apiError('juicyway_error', 'The bank could not be saved with our payout partner.', 502)
  return r.id
}

// Pay a beneficiary in US dollars from Aidi's Juicyway dollar balance. Amounts are in cents.
export async function juicywayPayout(beneficiaryId: string, amount: number, reference: string, description: string) {
  return juicyway<{ id: string; status?: string }>('/payouts', 'POST', {
    amount: Math.round(amount * 100), beneficiary: { id: beneficiaryId, type: 'bank_account' }, source_currency: 'USD', destination_currency: 'USD',
    reference, description: description.slice(0, 200) || 'Payment', fee_charged_to: 'sender'
  })
}

// Webhooks carry a checksum: HMAC SHA-256 of "event|data" (data as JSON with keys in alphabetical order), keyed with
// the business ID, hex, upper case.
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v)
export function juicywayChecksumOk(body: { event?: string; data?: unknown; checksum?: string }) {
  const key = rc().juicywayBusinessId
  if (!key || !body.checksum || !body.event) return false
  const want = createHmac('sha256', key).update(body.event + '|' + JSON.stringify(sorted(body.data ?? {}))).digest('hex').toUpperCase()
  const got = String(body.checksum).toUpperCase()
  return want.length === got.length && timingSafeEqual(Buffer.from(want), Buffer.from(got))
}
