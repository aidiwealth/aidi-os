// Aidi stablecoins for wealth clients: USDT/USDC balances on the client's wallet record, naira ↔ stablecoin
// conversion through Busha (rate locked by a quote), deposits to the client's own BitGo address, and withdrawals only
// to the client's allowlisted addresses (a new address waits before it can be used; staff approve; BitGo releases).
export const STABLE = ['USDT', 'USDC'] as const
export type Stable = typeof STABLE[number]
export async function activeVaults(): Promise<Vault[]> {
  return (await db().query<Vault>('SELECT id, asset, network, coin, wallet_id, wallet_type, decimals, rotate_each_deposit, busha_network, busha_inbound FROM wm.crypto_vaults WHERE active ORDER BY asset, network')).rows
}
// Available per currency: confirmed money less withdrawals asked for and not yet settled.
export async function walletAvailable(clientId: string, currency: string): Promise<number> {
  return Number((await db().query<{ b: string }>("SELECT coalesce(sum(CASE WHEN status = 'confirmed' THEN (CASE WHEN kind IN ('withdrawal','fee') THEN -amount ELSE amount END) WHEN status = 'requested' AND kind = 'withdrawal' THEN -amount ELSE 0 END), 0)::text AS b FROM wm.wallet_txns WHERE client_id = $1 AND currency = $2", [clientId, currency])).rows[0]?.b ?? 0)
}
// The client's deposit address on a vault (one per client; a fresh one on request or after each deposit if set).
export async function clientAddress(clientId: string, vaultId: string, fresh = false): Promise<string> {
  const v = (await activeVaults()).find((x) => x.id === vaultId)
  if (!v) throw apiError('invalid', 'That network is not available.')
  if (!fresh) { const a = (await db().query<{ address: string }>('SELECT address FROM wm.crypto_addresses WHERE client_id = $1 AND vault_id = $2 AND current ORDER BY created_at DESC LIMIT 1', [clientId, vaultId])).rows[0]; if (a) return a.address }
  const address = await bitgoNewAddress(v, 'wm:' + clientId)
  await db().query('UPDATE wm.crypto_addresses SET current = false WHERE client_id = $1 AND vault_id = $2', [clientId, vaultId])
  await db().query('INSERT INTO wm.crypto_addresses (client_id, vault_id, address) VALUES ($1,$2,$3)', [clientId, vaultId, address])
  return address
}
// Stablecoin moved (converted in or withdrawn) in the last 24 hours, for the daily limit.
export async function movedToday(clientId: string): Promise<number> {
  return Number((await db().query<{ n: string }>("SELECT coalesce(sum(amount), 0)::text AS n FROM wm.wallet_txns WHERE client_id = $1 AND currency IN ('USDT','USDC') AND status <> 'rejected' AND created_at > now() - interval '24 hours' AND (kind = 'withdrawal' OR (kind = 'deposit' AND detail ? 'conversion'))", [clientId])).rows[0]?.n ?? 0)
}
// Quotes are held server-side for their lifetime, so the client can only accept the rate they were shown.
const quotes = new Map<string, { clientId: string; dir: 'buy' | 'sell'; asset: Stable; pay: number; get: number; rate: number; bushaId: string; exp: number }>()
export async function stableQuote(clientId: string, dir: 'buy' | 'sell', asset: Stable, amount: number) {
  if (!(amount > 0)) throw apiError('invalid', 'Enter an amount.')
  const q = await busha('/v1/quotes', 'POST', dir === 'buy' ? { source_currency: 'NGN', target_currency: asset, source_amount: String(amount) } : { source_currency: asset, target_currency: 'NGN', source_amount: String(amount) })
  const d = (q?.data ?? q) as { id?: string; source_amount?: string; target_amount?: string; rate?: { rate?: string } | string; expires_at?: string }
  const pay = Number(d.source_amount ?? amount), get = Number(d.target_amount ?? 0)
  if (!d.id || !(get > 0)) throw apiError('busha_error', 'Busha did not return a price. Try again in a moment.', 502)
  const exp = Math.min(Date.parse(d.expires_at ?? '') || Date.now() + 30_000, Date.now() + 60_000)
  const token = randomToken().slice(0, 24)
  for (const [k, v] of quotes) if (v.exp < Date.now()) quotes.delete(k)
  quotes.set(token, { clientId, dir, asset, pay, get, rate: dir === 'buy' ? pay / get : get / pay, bushaId: d.id, exp })
  return { token, dir, asset, pay, get, rate: dir === 'buy' ? pay / get : get / pay, expires_at: new Date(exp).toISOString() }
}
export async function stableConvert(clientId: string, token: string, userId: string, dailyLimit: number) {
  const q = quotes.get(token)
  if (!q || q.clientId !== clientId) throw apiError('invalid', 'That price has expired. Get a new one.')
  if (q.exp < Date.now()) { quotes.delete(token); throw apiError('invalid', 'That price has expired. Get a new one.') }
  quotes.delete(token)
  const payCur = q.dir === 'buy' ? 'NGN' : q.asset, getCur = q.dir === 'buy' ? q.asset : 'NGN'
  if (q.pay > await walletAvailable(clientId, payCur)) throw apiError('invalid', 'That is more than your available balance.')
  const units = q.dir === 'buy' ? q.get : q.pay
  if (dailyLimit > 0 && (await movedToday(clientId)) + units > dailyLimit) throw apiError('limit', 'That goes over the daily limit of ' + dailyLimit.toLocaleString('en-US') + ' in stablecoins. Try a smaller amount or tomorrow.')
  const t = await busha('/v1/transfers', 'POST', { quote_id: q.bushaId })
  const ref = String((t?.data ?? t)?.id ?? q.bushaId)
  const conv = { conversion: ref, provider: 'busha', rate: q.rate, pay: { currency: payCur, amount: q.pay }, get: { currency: getCur, amount: q.get } }
  await db().query("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, reference, source, detail, created_by) VALUES ($1,$2,'withdrawal',$3,'confirmed',$4,'busha',$5,$6)", [clientId, payCur, q.pay, 'busha:' + ref + ':out', JSON.stringify(conv), userId])
  await db().query("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, reference, source, detail, created_by) VALUES ($1,$2,'deposit',$3,'confirmed',$4,'busha',$5,$6)", [clientId, getCur, q.get, 'busha:' + ref + ':in', JSON.stringify(conv), userId])
  return { ok: true, paid: q.pay, received: q.get, pay_currency: payCur, get_currency: getCur }
}
// Withdrawal request: only to an allowlisted address whose waiting time is over; staff then approve it.
export async function stableWithdrawRequest(clientId: string, asset: Stable, allowId: string, amount: number, userId: string, dailyLimit: number) {
  if (!(amount > 0)) throw apiError('invalid', 'Enter an amount.')
  const a = (await db().query<{ address: string; network: string; usable_from: string; label: string | null }>('SELECT address, network, usable_from, label FROM wm.crypto_allowlist WHERE id = $1 AND client_id = $2 AND asset = $3 AND removed_at IS NULL', [allowId, clientId, asset])).rows[0]
  if (!a) throw apiError('invalid', 'Choose one of your saved addresses.')
  if (new Date(a.usable_from) > new Date()) throw apiError('invalid', 'This address can be used from ' + new Date(a.usable_from).toLocaleString('en-GB') + '. New addresses wait before first use, for your safety.')
  if (!(await activeVaults()).some((v) => v.asset === asset && v.network === a.network)) throw apiError('invalid', 'Withdrawals on that network are not available.')
  if (amount > await walletAvailable(clientId, asset)) throw apiError('invalid', 'That is more than your available balance.')
  if (dailyLimit > 0 && (await movedToday(clientId)) + amount > dailyLimit) throw apiError('limit', 'That goes over the daily limit of ' + dailyLimit.toLocaleString('en-US') + ' in stablecoins.')
  const tx = (await db().query<{ id: string }>("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, source, detail, created_by) VALUES ($1,$2,'withdrawal',$3,'requested','request',$4,$5) RETURNING id", [clientId, asset, amount, JSON.stringify({ crypto: { network: a.network, address: a.address, label: a.label } , bank_details: (a.label ? a.label + ' · ' : '') + a.network + ' · ' + a.address.slice(0, 6) + '…' + a.address.slice(-6) }), userId])).rows[0]!
  wmAlert(clientId, 'asked to withdraw ' + amount.toLocaleString('en-US') + ' ' + asset, [['To', a.network + ' ' + a.address], ['Action', 'Approve in Wealth → client → Wallet (Send via BitGo)']])
  return { ok: true, id: tx.id }
}
// Staff approval: BitGo is asked to send it; BitGo's approvals and policies then release it, and its webhook settles.
export async function stableSend(txnId: string, by: string) {
  const t = (await db().query<{ amount: string; currency: string; detail: { crypto?: { network: string; address: string } } }>(
    `UPDATE wm.wallet_txns SET detail = detail || jsonb_build_object('bitgo', jsonb_build_object('state', 'sending', 'by', $2::text, 'at', now()))
      WHERE id = $1 AND kind = 'withdrawal' AND status = 'requested' AND currency IN ('USDT','USDC') AND detail ? 'crypto' AND NOT (detail ? 'bitgo') RETURNING amount, currency, detail`, [txnId, by])).rows[0]
  if (!t) throw apiError('invalid', 'This withdrawal is already being sent.', 409)
  const v = (await activeVaults()).find((x) => x.asset === t.currency && x.network === t.detail.crypto!.network)
  try {
    if (!v) throw apiError('invalid', 'No vault is set up for that network.')
    const r = await bitgoInitiate(v, t.detail.crypto!.address, Number(t.amount), 'aw' + txnId.replace(/-/g, ''), 'Aidi withdrawal ' + txnId)
    await db().query("UPDATE wm.wallet_txns SET detail = jsonb_set(detail, '{bitgo}', (detail->'bitgo') || jsonb_build_object('ref', $2::text, 'state', $3::text, 'vault', $4::text)) WHERE id = $1", [txnId, r.ref, r.state, v.id])
    return { state: r.state }
  } catch (e) { await db().query("UPDATE wm.wallet_txns SET detail = detail - 'bitgo' || jsonb_build_object('bitgo_error', $2::text) WHERE id = $1", [txnId, (e as Error).message.slice(0, 300)]); throw e }
}
// Address format by network, and a guard against "address poisoning": a new address that starts and ends like one the
// client already uses but differs in the middle is refused.
const FORMAT: Record<string, RegExp> = { tron: /^T[1-9A-HJ-NP-Za-km-z]{33}$/, ethereum: /^0x[0-9a-fA-F]{40}$/, polygon: /^0x[0-9a-fA-F]{40}$/, base: /^0x[0-9a-fA-F]{40}$/, bsc: /^0x[0-9a-fA-F]{40}$/, arbitrum: /^0x[0-9a-fA-F]{40}$/, solana: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/ }
export async function allowAdd(clientId: string, asset: Stable, network: string, address: string, label: string | null, userId: string, holdHours: number) {
  const addr = address.trim()
  const re = FORMAT[network]
  if (re && !re.test(addr)) throw apiError('invalid', 'That is not a valid ' + network + ' address. Copy it again from the wallet you are sending to.')
  if (!(await activeVaults()).some((v) => v.asset === asset && v.network === network)) throw apiError('invalid', asset + ' on ' + network + ' is not available.')
  const known = (await db().query<{ address: string }>('SELECT address FROM wm.crypto_allowlist WHERE client_id = $1 AND removed_at IS NULL UNION SELECT address FROM wm.crypto_addresses WHERE client_id = $1', [clientId])).rows.map((x) => x.address)
  const look = known.find((k) => k !== addr && k.slice(0, 4).toLowerCase() === addr.slice(0, 4).toLowerCase() && k.slice(-4).toLowerCase() === addr.slice(-4).toLowerCase())
  if (look) throw apiError('lookalike', 'This address looks like one you already use (' + look.slice(0, 6) + '…' + look.slice(-6) + ') but is different. That is a common scam (address poisoning). Copy the address from the source again and check every character.')
  const usable = new Date(Date.now() + Math.max(0, holdHours) * 3600_000)
  await db().query('INSERT INTO wm.crypto_allowlist (client_id, asset, network, address, label, usable_from, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING', [clientId, asset, network, addr, label, usable.toISOString(), userId])
  wmAlert(clientId, 'added a withdrawal address (' + asset + ' on ' + network + ')', [['Address', addr], ['Usable from', usable.toISOString()]])
  return { ok: true, usable_from: usable.toISOString() }
}
export async function stableView(clientId: string) {
  const vaults = await activeVaults()
  const bal: Record<string, number> = {}
  for (const a of STABLE) bal[a] = await walletAvailable(clientId, a)
  const addrs = (await db().query<{ vault_id: string; address: string }>('SELECT vault_id, address FROM wm.crypto_addresses WHERE client_id = $1 AND current', [clientId])).rows
  const allow = (await db().query('SELECT id, asset, network, address, label, usable_from FROM wm.crypto_allowlist WHERE client_id = $1 AND removed_at IS NULL ORDER BY created_at DESC', [clientId])).rows
  const txns = (await db().query("SELECT id, currency, kind, amount, status, source, detail, created_at FROM wm.wallet_txns WHERE client_id = $1 AND currency IN ('USDT','USDC') ORDER BY created_at DESC LIMIT 25", [clientId])).rows
  return { networks: vaults.map((v) => ({ id: v.id, asset: v.asset, network: v.network, address: addrs.find((a) => a.vault_id === v.id)?.address ?? null })), balances: bal, allowlist: allow, txns }
}
