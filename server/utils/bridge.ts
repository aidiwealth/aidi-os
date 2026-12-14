// Bridge (bridge.xyz): US customers' money, held by Bridge in the customer's own name. Aidi holds none of it.
// Each US customer (a person, or a company) is a Bridge customer, verified by Bridge, with:
//   · a Bridge wallet in their name that holds their USDC (Bridge's balance is the source of truth);
//   · a US account number (a Bridge virtual account) whose dollars arrive in that wallet as USDC;
//   · their US banks saved at Bridge, for dollars out.
// Every movement starts from the customer's own signed-in session; Aidi's fee is Bridge's developer fee.
// Keys: NUXT_BRIDGE_API_KEY, NUXT_BRIDGE_ENV (sandbox | production). Every call is logged as [bridge].
const rc = () => useRuntimeConfig() as unknown as Record<string, string>
export const bridgeReady = () => !!rc().bridgeApiKey
const base = () => (rc().bridgeEnv === 'production' ? 'https://api.bridge.xyz/v0' : 'https://api.sandbox.bridge.xyz/v0')
export const BRIDGE_CHAINS = ['base', 'solana', 'ethereum', 'polygon', 'arbitrum'] as const
const chainOf = async () => { const c = String((await wmSettings()).US.bridge_chain ?? 'base'); return (BRIDGE_CHAINS as readonly string[]).includes(c) ? c : 'base' }

export async function bridge<T = any>(path: string, method = 'GET', body?: unknown, idem?: string): Promise<T> {
  const t0 = Date.now()
  const res = await fetch(base() + path, { method, headers: { 'Api-Key': rc().bridgeApiKey!, 'content-type': 'application/json', ...(method !== 'GET' ? { 'Idempotency-Key': idem ?? randomToken().slice(0, 32) } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) })
  const txt = await res.text()
  console.log('[bridge]', method, path.replace(/[0-9a-f-]{20,}/g, '…'), res.status, Date.now() - t0 + 'ms', res.ok ? '' : txt.slice(0, 300))
  let j: any = {}; try { j = txt ? JSON.parse(txt) : {} } catch { /* not JSON */ }
  if (!res.ok) throw apiError('bridge_error', 'Bridge: ' + String(j.message ?? j.error ?? ('HTTP ' + res.status)).slice(0, 200), 502)
  return j as T
}

type BridgeDetail = { kyc_link_id?: string; kyc_link?: string; tos_link?: string; kyc_status?: string; tos_status?: string; wallet?: { id: string; address: string; chain: string }; virtual_account_id?: string; deposit?: Record<string, unknown> }
async function detailOf(clientId: string) { const p = await providerRow(clientId, 'bridge'); return { p, d: (p?.detail ?? {}) as BridgeDetail } }

export async function bridgeView(clientId: string) {
  const { p, d } = await detailOf(clientId)
  const banks = (await db().query<{ id: string; label: string | null; usable_from: string }>("SELECT id, label, usable_from FROM wm.crypto_allowlist WHERE client_id = $1 AND removed_at IS NULL AND network IN ('ach','wire')", [clientId])).rows
  return { started: !!p, status: p?.status ?? null, kyc_link: d.kyc_link ?? null, tos_link: d.tos_link ?? null, kyc_status: d.kyc_status ?? null, tos_status: d.tos_status ?? null, deposit: d.deposit ?? null, wallet: d.wallet ?? null, banks }
}

// Start: a Bridge link where the customer accepts Bridge's terms and is verified (a company as a business).
export async function bridgeStart(clientId: string) {
  const c = (await db().query<{ name: string; contact_name: string | null; email: string | null; kind: string }>('SELECT name, contact_name, email, kind FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  if (!c?.email) throw apiError('invalid', 'Add your email to your account first.')
  const biz = c.kind === 'business'
  const k = await bridge('/kyc_links', 'POST', { full_name: biz ? c.name : c.contact_name || c.name, email: c.email, type: biz ? 'business' : 'individual' }, 'kyc-' + clientId)
  await saveProvider(clientId, 'bridge', k.customer_id ?? null, 'started', { kyc_link_id: k.id, kyc_link: k.kyc_link, tos_link: k.tos_link, kyc_status: k.kyc_status, tos_status: k.tos_status })
  return bridgeRefresh(clientId)
}

// Once Bridge approves the customer: their wallet, then their US account number paying into it.
export async function bridgeRefresh(clientId: string) {
  const { p, d } = await detailOf(clientId)
  if (!p || !d.kyc_link_id) return bridgeView(clientId)
  const k = await bridge('/kyc_links/' + d.kyc_link_id)
  const ok = k.kyc_status === 'approved' && k.tos_status === 'approved'
  await saveProvider(clientId, 'bridge', k.customer_id ?? null, ok ? 'active' : k.kyc_status === 'rejected' ? 'rejected' : 'pending', { kyc_status: k.kyc_status, tos_status: k.tos_status })
  if (!ok || !k.customer_id) return bridgeView(clientId)
  // Nigerian clients use Bridge only to pay US banks (ng-usd.ts): no wallet or account number for them.
  if ((await db().query<{ country: string }>('SELECT country FROM wm.clients WHERE id = $1', [clientId])).rows[0]?.country === 'NG') return bridgeView(clientId)
  let wallet = d.wallet
  if (!wallet) {
    const chain = await chainOf()
    const w = await bridge('/customers/' + k.customer_id + '/wallets', 'POST', { chain }, 'wallet-' + clientId + '-' + chain)
    wallet = { id: w.id, address: w.address, chain: w.chain ?? chain }
    await saveProvider(clientId, 'bridge', null, null, { wallet })
  }
  if (!d.deposit) {
    const fee = await moneyFeePct(clientId)
    const va = await bridge('/customers/' + k.customer_id + '/virtual_accounts', 'POST', { source: { currency: 'usd' }, destination: { currency: 'usdc', payment_rail: wallet.chain, bridge_wallet_id: wallet.id }, ...(fee > 0 ? { developer_fee_percent: String(fee) } : {}) }, 'va-' + clientId)
    const i = va.source_deposit_instructions ?? {}
    await saveProvider(clientId, 'bridge', null, null, { virtual_account_id: va.id, deposit: { bank_name: i.bank_name, routing: i.bank_routing_number, account: i.bank_account_number, beneficiary: i.bank_beneficiary_name, bank_address: i.bank_address, rails: i.payment_rails ?? (i.payment_rail ? [i.payment_rail] : []) } })
  }
  return bridgeView(clientId)
}

// The customer's USDC at Bridge, and the wallet's history (deposits and withdrawals), straight from Bridge.
export async function bridgeBalance(clientId: string): Promise<number> {
  const { p, d } = await detailOf(clientId)
  if (!p?.external_id || !d.wallet) return 0
  const w = await bridge<{ balances?: { balance: string; currency: string }[] }>('/customers/' + p.external_id + '/wallets/' + d.wallet.id)
  return (w.balances ?? []).filter((b) => b.currency?.toLowerCase() === 'usdc').reduce((s, b) => s + Number(b.balance || 0), 0)
}
export async function bridgeHistory(clientId: string) {
  const { d } = await detailOf(clientId)
  if (!d.wallet) return []
  const h = await bridge<{ data?: { id: string; amount: string; currency: string; type: string; created_at: string; destination?: Record<string, unknown> | null; source?: Record<string, unknown> | null }[] }>('/wallets/' + d.wallet.id + '/history?limit=50')
  return h.data ?? []
}

// Save a US bank for dollars out. It is registered at Bridge in the customer's name and waits like a new address.
export async function bridgeBankAdd(clientId: string, b: { owner: string; bank: string; routing: string; account: string; type: 'checking' | 'savings'; street: string; city: string; state: string; zip: string }, userId: string, holdHours: number, rail: 'ach' | 'wire' = 'ach'): Promise<{ ok: true; usable_from: string; allow_id: string | null }> {
  const { p } = await detailOf(clientId)
  if (!p?.external_id || p.status !== 'active') throw apiError('invalid', 'Finish verifying with Bridge first.')
  if (!/^\d{9}$/.test(b.routing)) throw apiError('invalid', 'The routing number is 9 digits.')
  if (!/^\d{4,17}$/.test(b.account)) throw apiError('invalid', 'Check the account number.')
  const ea = await bridge('/customers/' + p.external_id + '/external_accounts', 'POST', { currency: 'usd', account_type: 'us', bank_name: b.bank, account_owner_name: b.owner, account: { account_number: b.account, routing_number: b.routing, checking_or_savings: b.type }, address: { street_line_1: b.street, city: b.city, state: b.state, postal_code: b.zip, country: 'USA' } })
  const last4 = b.account.slice(-4), usable = new Date(Date.now() + Math.max(0, holdHours) * 3600_000)
  const row = (await db().query<{ id: string }>("INSERT INTO wm.crypto_allowlist (client_id, asset, network, address, label, usable_from, created_by) VALUES ($1,'USDC',$6,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id", [clientId, 'bank:' + ea.id, 'Bank ' + b.bank.slice(0, 30) + ' ••' + last4 + ' (US dollars)', usable.toISOString(), userId, rail])).rows[0]
  wmAlert(clientId, 'saved a US bank for dollars out (Bridge, ' + rail + ')', [['Bank', b.bank + ' ••' + last4], ['Usable from', usable.toISOString()]])
  return { ok: true, usable_from: usable.toISOString(), allow_id: row?.id ?? null }
}

// Send, on the customer's own instruction: USDC to a saved address, or dollars to a saved bank. Bridge moves it from
// the customer's wallet; Aidi's fee (if any) is Bridge's developer fee on the transfer. The ledger records it.
export async function bridgeSend(clientId: string, allowId: string, amount: number, userId: string, dailyLimit: number) {
  if (!(amount > 0)) throw apiError('invalid', 'Enter an amount.')
  const { p, d } = await detailOf(clientId)
  if (!p?.external_id || p.status !== 'active' || !d.wallet) throw apiError('invalid', 'Finish verifying with Bridge first.')
  const a = (await db().query<{ address: string; network: string; usable_from: string; label: string | null }>("SELECT address, network, usable_from, label FROM wm.crypto_allowlist WHERE id = $1 AND client_id = $2 AND asset = 'USDC' AND removed_at IS NULL", [allowId, clientId])).rows[0]
  if (!a) throw apiError('invalid', 'Choose one of your saved addresses or banks.')
  if (new Date(a.usable_from) > new Date()) throw apiError('invalid', 'This can be used from ' + new Date(a.usable_from).toLocaleString('en-GB') + '. New addresses and banks wait before first use, for your safety.')
  if (amount > await bridgeBalance(clientId)) throw apiError('invalid', 'That is more than your balance.')
  if (dailyLimit > 0 && (await movedToday(clientId)) + amount > dailyLimit) throw apiError('limit', 'That goes over the daily limit of ' + dailyLimit.toLocaleString('en-US') + '.')
  const bank = a.network === 'ach' || a.network === 'wire'
  if (!bank && a.network !== d.wallet.chain) throw apiError('invalid', 'That address is on another network.')
  const pct = await moneyFeePct(clientId), fee = Math.round(amount * pct) / 100
  const tx = (await db().query<{ id: string }>("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, source, detail, created_by) VALUES ($1,'USDC','withdrawal',$2,'pending','bridge',$3,$4) RETURNING id", [clientId, amount, JSON.stringify({ to: { label: a.label, network: a.network, address: bank ? null : a.address }, fee }), userId])).rows[0]!
  try {
    const t = await bridge('/transfers', 'POST', { amount: amount.toFixed(2), on_behalf_of: p.external_id, developer_fee: fee.toFixed(2), source: { payment_rail: 'bridge_wallet', currency: 'usdc', bridge_wallet_id: d.wallet.id }, destination: bank ? { payment_rail: a.network, currency: 'usd', external_account_id: a.address.slice(5) } : { payment_rail: a.network, currency: 'usdc', to_address: a.address } }, 'send-' + tx.id)
    await db().query("UPDATE wm.wallet_txns SET reference = $2, detail = detail || jsonb_build_object('bridge', jsonb_build_object('transfer', $2::text, 'state', $3::text)) WHERE id = $1", [tx.id, String(t.id), String(t.state ?? 'awaiting_funds')])
  } catch (e) { await db().query("UPDATE wm.wallet_txns SET status = 'rejected', detail = detail || jsonb_build_object('error', $2::text) WHERE id = $1", [tx.id, (e as Error).message.slice(0, 200)]); throw e }
  wmAlert(clientId, 'sent ' + amount.toLocaleString('en-US') + ' USDC' + (bank ? ' to their bank' : ''), [['To', a.label ?? a.address]])
  return { ok: true, id: tx.id }
}
// Bring sends that are still moving up to date with Bridge (on view).
export async function bridgeSettle(clientId: string) {
  const open = (await db().query<{ id: string; reference: string }>("SELECT id, reference FROM wm.wallet_txns WHERE client_id = $1 AND source = 'bridge' AND status = 'pending' AND reference IS NOT NULL", [clientId])).rows
  for (const t of open) {
    try {
      const r = await bridge('/transfers/' + t.reference)
      const st = String(r.state ?? '')
      const status = st === 'payment_processed' ? 'confirmed' : ['returned', 'refunded', 'error', 'canceled', 'undeliverable'].includes(st) ? 'rejected' : 'pending'
      await db().query("UPDATE wm.wallet_txns SET status = $2, detail = jsonb_set(detail, '{bridge,state}', to_jsonb($3::text)) WHERE id = $1", [t.id, status, st])
    } catch { /* checked again next time */ }
  }
}

// The stablecoin screen for a US customer: one USDC wallet at Bridge; saved addresses and banks; history from Bridge.
export async function bridgeStableView(clientId: string) {
  const { d } = await detailOf(clientId)
  await bridgeSettle(clientId)
  const [bal, hist] = await Promise.all([bridgeBalance(clientId).catch(() => 0), bridgeHistory(clientId).catch(() => [])])
  const allow = (await db().query("SELECT id, asset, network, address, label, usable_from FROM wm.crypto_allowlist WHERE client_id = $1 AND removed_at IS NULL AND asset = 'USDC' ORDER BY created_at DESC", [clientId])).rows
  const ins = hist.filter((h) => ['deposit', 'direct_deposit', 'return', 'card_refund'].includes(h.type)).map((h) => ({ id: h.id, currency: 'USDC', kind: 'deposit', amount: h.amount, status: 'confirmed', source: 'bridge', detail: { type: h.type }, created_at: h.created_at }))
  await keepDeposits(clientId, 'bridge', ins)
  const txns = (await db().query("SELECT id, currency, kind, amount, status, source, detail, created_at FROM wm.wallet_txns WHERE client_id = $1 AND source = 'bridge' ORDER BY created_at DESC LIMIT 30", [clientId])).rows
  return { held_by: 'bridge', networks: d.wallet ? [{ id: 'bridge', asset: 'USDC', network: d.wallet.chain, address: d.wallet.address }] : [], balances: { USDC: bal }, allowlist: allow, txns }
}
