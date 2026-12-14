// Stablecoins. Two models, by the customer's country:
//   · US customers: held in the customer's own name by their money provider (BitGo Crypto-as-a-Service by default,
//     or Bridge; server/utils/us-money.ts). Aidi holds none of it; every send starts from the customer's session.
//   · Nigerian customers (Aidi Technology Limited): USDT/USDC on the customer's wallet record, held in Aidi's BitGo
//     vaults; naira in and out through Busha (or a Nomba naira account converted through Busha); withdrawals only to
//     allowlisted addresses, approved by staff.
// Both: a new address (or bank) waits before first use, look-alike addresses are refused, and a daily limit applies.
export const isUS = async (clientId: string) => (await db().query<{ country: string }>('SELECT country FROM wm.clients WHERE id = $1', [clientId])).rows[0]?.country === 'US'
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
  if (await isUS(clientId)) return (await usMoney(clientId)).address(clientId)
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
// Convert (Nigerian clients on Nomba): naira from the client's Nomba balance buys USDT or USDC through Busha. Busha
// quotes the price (held for a minute, server-side) and gives a deposit account for that quote; Aidi pays it from
// Nomba, and Busha sends the coins to the client's BitGo vault, where they are credited once delivered.
const quotes = new Map<string, { clientId: string; asset: Stable; pay: number; get: number; rate: number; exp: number }>()
export async function stableQuote(clientId: string, asset: Stable, ngn: number) {
  if (!(ngn >= 1000)) throw apiError('invalid', 'The smallest amount is ₦1,000.')
  if (ngn > await walletAvailable(clientId, 'NGN')) throw apiError('invalid', 'That is more than your naira balance.')
  const e = await nairaEstimate(asset, 'in', ngn)
  if (!(e.get > 0)) throw apiError('busha_error', 'Busha did not return a price. Try again in a moment.', 502)
  const token = randomToken().slice(0, 24), exp = Date.now() + 60_000
  for (const [k, v] of quotes) if (v.exp < Date.now()) quotes.delete(k)
  quotes.set(token, { clientId, asset, pay: e.pay, get: e.get, rate: e.rate, exp })
  return { token, dir: 'buy' as const, asset, pay: e.pay, get: e.get, rate: e.rate, expires_at: new Date(exp).toISOString() }
}
export async function stableConvert(clientId: string, token: string, userId: string, dailyLimit: number) {
  const q = quotes.get(token)
  if (!q || q.clientId !== clientId || q.exp < Date.now()) { quotes.delete(token); throw apiError('invalid', 'That price has expired. Get a new one.') }
  quotes.delete(token)
  if (q.pay > await walletAvailable(clientId, 'NGN')) throw apiError('invalid', 'That is more than your naira balance.')
  if (dailyLimit > 0 && (await movedToday(clientId)) + q.get > dailyLimit) throw apiError('limit', 'That goes over the daily limit of ' + dailyLimit.toLocaleString('en-US') + ' in stablecoins. Try a smaller amount or tomorrow.')
  const t = await nairaIn(clientId, q.asset, q.pay, userId)
  const bank = (await nombaBanks()).find((b) => b.name.toLowerCase() === String(t.account.bank ?? '').toLowerCase())
  const drop = () => db().query("UPDATE wm.wallet_txns SET status = 'rejected' WHERE reference = $1", ['busha:' + t.transfer])
  if (!bank) { console.log('[convert] Busha bank not on Nomba list:', t.account.bank); await drop(); throw apiError('busha_error', 'Could not pay for this conversion right now. Nothing was taken; try again later.', 502) }
  const ref = 'cv' + String(t.transfer).replace(/[^a-zA-Z0-9]/g, '').slice(0, 28)
  const out = (await db().query<{ id: string }>("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, reference, source, detail, created_by) VALUES ($1,'NGN','withdrawal',$2,'confirmed',$3,'convert',$4,$5) RETURNING id", [clientId, q.pay, 'convert:' + t.transfer, JSON.stringify({ convert: { busha: t.transfer, asset: q.asset, get: t.get, rate: q.rate } }), userId])).rows[0]!
  const paid = await nombaTransfer({ amount: q.pay, accountNumber: String(t.account.number), accountName: String(t.account.name ?? 'Busha'), bankCode: bank.code, ref, narration: 'Aidi convert ' + q.asset }).catch(() => ({ state: 'FAILED' as const, id: null }))
  if (paid.state === 'FAILED') { await db().query("UPDATE wm.wallet_txns SET status = 'rejected' WHERE id = $1", [out.id]); await drop(); throw apiError('nomba_error', 'The payment for this conversion did not go through. Nothing was taken; try again.', 502) }
  return { ok: true, paid: q.pay, received: t.get, pay_currency: 'NGN', get_currency: q.asset, arriving: true }
}
// Withdrawal request: only to an allowlisted address whose waiting time is over; staff then approve it.
export async function stableWithdrawRequest(clientId: string, asset: Stable, allowId: string, amount: number, userId: string, dailyLimit: number) {
  if (await isUS(clientId)) return (await usMoney(clientId)).send(clientId, allowId, amount, userId, dailyLimit)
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
// Nigerian customers only. Staff approval: BitGo is asked to send it; BitGo's approvals and policies release it.
export async function stableSend(txnId: string, by: string) {
  const t = (await db().query<{ amount: string; currency: string; detail: { crypto?: { network: string; address: string } } }>(
    `UPDATE wm.wallet_txns SET detail = detail || jsonb_build_object('bitgo', jsonb_build_object('state', 'sending', 'by', $2::text, 'at', now()))
      WHERE id = $1 AND kind = 'withdrawal' AND status = 'requested' AND source = 'request' AND currency IN ('USDT','USDC') AND detail ? 'crypto' AND NOT (detail ? 'bitgo') RETURNING amount, currency, detail`, [txnId, by])).rows[0]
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
  const us = await isUS(clientId)
  if (us ? asset !== 'USDC' || network !== (await (await usMoney(clientId)).chain(clientId)) : !(await activeVaults()).some((v) => v.asset === asset && v.network === network)) throw apiError('invalid', asset + ' on ' + network + ' is not available.')
  const known = (await db().query<{ address: string }>('SELECT address FROM wm.crypto_allowlist WHERE client_id = $1 AND removed_at IS NULL UNION SELECT address FROM wm.crypto_addresses WHERE client_id = $1', [clientId])).rows.map((x) => x.address)
  const look = known.find((k) => k !== addr && k.slice(0, 4).toLowerCase() === addr.slice(0, 4).toLowerCase() && k.slice(-4).toLowerCase() === addr.slice(-4).toLowerCase())
  if (look) throw apiError('lookalike', 'This address looks like one you already use (' + look.slice(0, 6) + '…' + look.slice(-6) + ') but is different. That is a common scam (address poisoning). Copy the address from the source again and check every character.')
  const usable = new Date(Date.now() + Math.max(0, holdHours) * 3600_000)
  const row = (await db().query<{ id: string }>('INSERT INTO wm.crypto_allowlist (client_id, asset, network, address, label, usable_from, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id', [clientId, asset, network, addr, label, usable.toISOString(), userId])).rows[0]
  wmAlert(clientId, 'added a withdrawal address (' + asset + ' on ' + network + ')', [['Address', addr], ['Usable from', usable.toISOString()]])
  return { ok: true, usable_from: usable.toISOString(), allow_id: row?.id ?? null }
}
export async function stableView(clientId: string) {
  if (await isUS(clientId)) return (await usMoney(clientId)).view(clientId)
  const vaults = await activeVaults()
  const bal: Record<string, number> = {}
  for (const a of STABLE) bal[a] = await walletAvailable(clientId, a)
  const addrs = (await db().query<{ vault_id: string; address: string }>('SELECT vault_id, address FROM wm.crypto_addresses WHERE client_id = $1 AND current', [clientId])).rows
  const allow = (await db().query('SELECT id, asset, network, address, label, usable_from FROM wm.crypto_allowlist WHERE client_id = $1 AND removed_at IS NULL ORDER BY created_at DESC', [clientId])).rows
  const txns = (await db().query("SELECT id, currency, kind, amount, status, source, detail, created_at FROM wm.wallet_txns WHERE client_id = $1 AND currency IN ('USDT','USDC') ORDER BY created_at DESC LIMIT 25", [clientId])).rows
  return { held_by: 'aidi', networks: vaults.map((v) => ({ id: v.id, asset: v.asset, network: v.network, address: addrs.find((a) => a.vault_id === v.id)?.address ?? null })), balances: bal, allowlist: allow, txns }
}
