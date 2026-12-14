// BitGo (custody): Aidi's stablecoin vaults. Server settings only, never in the database or code:
//   NUXT_BITGO_ACCESS_TOKEN (long-lived token, IP-restricted to Aidi's server in BitGo), NUXT_BITGO_ENV (test | prod;
//   test unless set to prod), NUXT_BITGO_WEBHOOK_SECRET (optional; events are always re-read from BitGo before use).
// Withdrawals are only initiated here: BitGo's own policies, approvals and video verification release them.
import { createHmac, timingSafeEqual } from 'node:crypto'
const rc = () => useRuntimeConfig() as unknown as Record<string, string>
export const bitgoReady = () => !!rc().bitgoAccessToken
export const bitgoProd = () => rc().bitgoEnv === 'prod'
const base = () => (bitgoProd() ? 'https://app.bitgo.com' : 'https://app.bitgo-test.com')
export async function bitgo<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  if (!bitgoReady()) throw apiError('bitgo_off', 'BitGo is not connected (NUXT_BITGO_ACCESS_TOKEN).', 503)
  // Every call is logged ([bitgo] method, path, status, time) so a slow or refused call shows in the runtime logs.
  // 15 seconds, so the person sees BitGo's answer before the page itself gives up waiting.
  const t0 = Date.now(), what = method + ' ' + path.replace(/\/wallet\/[^/]+/, '/wallet/…')
  let res: Response
  try { res = await fetch(base() + path, { method, headers: { authorization: 'Bearer ' + rc().bitgoAccessToken, 'content-type': 'application/json', accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) }) } catch (e) { console.error('[bitgo]', what, (e as Error).name === 'TimeoutError' ? 'timed out' : (e as Error).message, Date.now() - t0 + 'ms', bitgoProd() ? 'prod' : 'test'); throw apiError('bitgo_unreachable', 'BitGo could not be reached (' + ((e as Error).name === 'TimeoutError' ? 'timed out' : (e as Error).message) + '). Try again in a minute.', 502) }
  const text = await res.text(); let j: any = {}; try { j = text ? JSON.parse(text) : {} } catch { j = { error: text.slice(0, 200) } }
  console.log('[bitgo]', what, res.status, Date.now() - t0 + 'ms', bitgoProd() ? 'prod' : 'test', res.ok ? '' : text.slice(0, 200))
  if (!res.ok) throw apiError('bitgo_error', 'BitGo: ' + (j.error ?? j.message ?? 'HTTP ' + res.status), res.status === 429 ? 429 : 502)
  return j as T
}
// Coin names go into the path as BitGo writes them (ttrx:usdt keeps its colon; %3A is refused as an unknown coin).
// A token lives in a wallet of its base chain (ttrx:usdt in a ttrx wallet): addresses and balances are asked of that.
const enc = (c: string) => c.split(':').map(encodeURIComponent).join(':')
const baseCoin = (c: string) => c.split(':')[0]!
export interface Vault { id: string; asset: string; network: string; coin: string; wallet_id: string; wallet_type: 'custody-multisig' | 'custody-mpc'; decimals: number; rotate_each_deposit: boolean; busha_network?: string | null; busha_inbound?: string | null }
export async function bitgoNewAddress(v: Vault, label: string): Promise<string> {
  const r = await bitgo<{ address?: string }>(`/api/v2/${enc(baseCoin(v.coin))}/wallet/${encodeURIComponent(v.wallet_id)}/address`, 'POST', { label: label.slice(0, 250) })
  if (!r.address) throw apiError('bitgo_error', 'BitGo did not return an address (some networks create it a moment later; try again).', 502)
  return r.address
}
export async function bitgoWallet(v: Vault): Promise<{ balance: number; confirmed: number }> {
  const r = await bitgo<{ balanceString?: string; confirmedBalanceString?: string; tokens?: Record<string, { balanceString?: string; confirmedBalanceString?: string }> }>(`/api/v2/${enc(baseCoin(v.coin))}/wallet/${encodeURIComponent(v.wallet_id)}`)
  const t = v.coin.includes(':') ? r.tokens?.[v.coin] ?? r.tokens?.[v.coin.toLowerCase()] ?? { balanceString: '0', confirmedBalanceString: '0' } : r
  const u = (s?: string) => Number(s ?? 0) / 10 ** v.decimals
  return { balance: u(t.balanceString), confirmed: u(t.confirmedBalanceString ?? t.balanceString) }
}
export const toBase = (amount: number, decimals: number) => BigInt(Math.round(amount * 10 ** Math.min(decimals, 8))) * 10n ** BigInt(Math.max(0, decimals - 8))
// Starts a withdrawal in BitGo; it then waits for BitGo's approvals. Returns BitGo's reference.
export async function bitgoInitiate(v: Vault, address: string, amount: number, key: string, comment: string): Promise<{ ref: string; state: string }> {
  const value = toBase(amount, v.decimals).toString()
  if (v.wallet_type === 'custody-mpc') {
    const r = await bitgo<{ txRequestId?: string; state?: string }>(`/api/v2/wallet/${encodeURIComponent(v.wallet_id)}/txrequests`, 'POST', { idempotencyKey: key, intent: { intentType: 'payment', comment: comment.slice(0, 200), recipients: [{ address: { address }, amount: { value, symbol: v.coin } }] }, apiVersion: 'full', preview: false })
    return { ref: r.txRequestId ?? key, state: r.state ?? 'pendingApproval' }
  }
  const r = await bitgo<{ pendingApproval?: { id?: string; state?: string }; transfer?: { id?: string; state?: string }; txid?: string }>(`/api/v2/${enc(v.coin)}/wallet/${encodeURIComponent(v.wallet_id)}/tx/initiate`, 'POST', { recipients: [{ address, amount: value }], comment: comment.slice(0, 200), sequenceId: key })
  return { ref: r.pendingApproval?.id ?? r.transfer?.id ?? r.txid ?? key, state: r.pendingApproval?.state ?? r.transfer?.state ?? 'pendingApproval' }
}
export async function bitgoTransfer(coin: string, walletId: string, transferId: string): Promise<any> {
  return bitgo(`/api/v2/${enc(baseCoin(coin))}/wallet/${encodeURIComponent(walletId)}/transfer/${encodeURIComponent(transferId)}`)
}
export function bitgoSignatureOk(raw: string, sig: string): boolean | null {
  const k = rc().bitgoWebhookSecret
  if (!k) return null
  if (!sig) return false
  const want = createHmac('sha256', k).update(raw).digest('hex'), a = Buffer.from(want), b = Buffer.from(sig.trim().toLowerCase())
  return a.length === b.length && timingSafeEqual(a, b)
}
