// Bridge (bridge.xyz): US dollars in and out of stablecoins for US wealth clients.
// In: the client gets a US bank account number (a Bridge virtual account); dollars sent to it arrive as USDC at their
//     own deposit address in Aidi's BitGo vault, and are credited like any other deposit.
// Out: the client saves their US bank; Bridge gives a "liquidation address" for it, saved as one of their withdrawal
//     addresses. USDC sent there (through the usual Send and staff approval) is paid to the bank in dollars.
// Keys: NUXT_BRIDGE_API_KEY, NUXT_BRIDGE_ENV (sandbox | production). Every call is logged as [bridge].
const rc = () => useRuntimeConfig() as unknown as Record<string, string>
export const bridgeReady = () => !!rc().bridgeApiKey
const base = () => (rc().bridgeEnv === 'production' ? 'https://api.bridge.xyz/v0' : 'https://api.sandbox.bridge.xyz/v0')
// The networks Bridge pays USDC on, by Aidi's vault network name.
const RAIL: Record<string, string> = { ethereum: 'ethereum', polygon: 'polygon', base: 'base', arbitrum: 'arbitrum', solana: 'solana', tron: 'tron' }

export async function bridge<T = any>(path: string, method = 'GET', body?: unknown, idem?: string): Promise<T> {
  const t0 = Date.now()
  const res = await fetch(base() + path, { method, headers: { 'Api-Key': rc().bridgeApiKey!, 'content-type': 'application/json', ...(method !== 'GET' ? { 'Idempotency-Key': idem ?? randomToken().slice(0, 32) } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) })
  const txt = await res.text()
  console.log('[bridge]', method, path.replace(/[0-9a-f-]{20,}/g, '…'), res.status, Date.now() - t0 + 'ms', res.ok ? '' : txt.slice(0, 300))
  let j: any = {}; try { j = txt ? JSON.parse(txt) : {} } catch { /* not JSON */ }
  if (!res.ok) throw apiError('bridge_error', 'Bridge: ' + String(j.message ?? j.error ?? ('HTTP ' + res.status)).slice(0, 200), 502)
  return j as T
}

// The USDC vault Bridge delivers to and takes from (the first active USDC vault on a network Bridge supports).
async function usdcVault() { return (await activeVaults()).find((v) => v.asset === 'USDC' && RAIL[v.network]) ?? null }

export async function bridgeView(clientId: string) {
  const p = await providerRow(clientId, 'bridge')
  const d = (p?.detail ?? {}) as Record<string, any>
  const banks = (await db().query<{ id: string; label: string | null; address: string; usable_from: string }>("SELECT id, label, address, usable_from FROM wm.crypto_allowlist WHERE client_id = $1 AND removed_at IS NULL AND label LIKE 'Bank%' AND asset = 'USDC'", [clientId])).rows
  return { started: !!p, status: p?.status ?? null, kyc_link: d.kyc_link ?? null, tos_link: d.tos_link ?? null, kyc_status: d.kyc_status ?? null, tos_status: d.tos_status ?? null, deposit: d.deposit ?? null, banks, vault: !!(await usdcVault()) }
}

// Start: a Bridge link where the client accepts Bridge's terms and verifies their identity.
export async function bridgeStart(clientId: string) {
  const c = (await db().query<{ name: string; contact_name: string | null; email: string | null; kind: string }>('SELECT name, contact_name, email, kind FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  if (!c?.email) throw apiError('invalid', 'Add your email to your account first.')
  // A company (a Finvry money account) is verified as a business; a person as an individual.
  const biz = c.kind === 'business'
  const k = await bridge('/kyc_links', 'POST', { full_name: biz ? c.name : c.contact_name || c.name, email: c.email, type: biz ? 'business' : 'individual' }, 'kyc-' + clientId)
  await saveProvider(clientId, 'bridge', k.customer_id ?? null, 'started', { kyc_link_id: k.id, kyc_link: k.kyc_link, tos_link: k.tos_link, kyc_status: k.kyc_status, tos_status: k.tos_status })
  return bridgeRefresh(clientId)
}

// Check where verification stands; once approved, open the dollar account that pays in as USDC.
export async function bridgeRefresh(clientId: string) {
  const p = await providerRow(clientId, 'bridge')
  if (!p) return bridgeView(clientId)
  const d = p.detail as Record<string, any>
  if (d.kyc_link_id) {
    const k = await bridge('/kyc_links/' + d.kyc_link_id)
    const ok = k.kyc_status === 'approved' && k.tos_status === 'approved'
    await saveProvider(clientId, 'bridge', k.customer_id ?? null, ok ? 'active' : k.kyc_status === 'rejected' ? 'rejected' : 'pending', { kyc_status: k.kyc_status, tos_status: k.tos_status })
    if (ok && k.customer_id && !d.deposit) {
      const v = await usdcVault()
      if (v) {
        const address = await clientAddress(clientId, v.id)
        const fee = await moneyFeePct(clientId)
        const va = await bridge('/customers/' + k.customer_id + '/virtual_accounts', 'POST', { source: { currency: 'usd' }, destination: { currency: 'usdc', payment_rail: RAIL[v.network], address }, ...(fee > 0 ? { developer_fee_percent: String(fee) } : {}) }, 'va-' + clientId)
        const i = va.source_deposit_instructions ?? {}
        await saveProvider(clientId, 'bridge', null, null, { virtual_account_id: va.id, deposit: { bank_name: i.bank_name, routing: i.bank_routing_number, account: i.bank_account_number, beneficiary: i.bank_beneficiary_name, bank_address: i.bank_address, rails: i.payment_rails ?? (i.payment_rail ? [i.payment_rail] : []), to: address, network: v.network } })
      }
    }
  }
  return bridgeView(clientId)
}

// Save a US bank for cashing out: Bridge registers it and returns an address; USDC sent there is paid to the bank.
export async function bridgeBankAdd(clientId: string, b: { owner: string; bank: string; routing: string; account: string; type: 'checking' | 'savings'; street: string; city: string; state: string; zip: string }, userId: string, holdHours: number) {
  const p = await providerRow(clientId, 'bridge')
  if (!p?.external_id || p.status !== 'active') throw apiError('invalid', 'Finish verifying with Bridge first.')
  if (!/^\d{9}$/.test(b.routing)) throw apiError('invalid', 'The routing number is 9 digits.')
  if (!/^\d{4,17}$/.test(b.account)) throw apiError('invalid', 'Check the account number.')
  const v = await usdcVault()
  if (!v) throw apiError('invalid', 'USDC is not set up yet.')
  const ea = await bridge('/customers/' + p.external_id + '/external_accounts', 'POST', { currency: 'usd', account_type: 'us', bank_name: b.bank, account_owner_name: b.owner, account: { account_number: b.account, routing_number: b.routing, checking_or_savings: b.type }, address: { street_line_1: b.street, city: b.city, state: b.state, postal_code: b.zip, country: 'USA' } })
  const la = await bridge('/customers/' + p.external_id + '/liquidation_addresses', 'POST', { chain: RAIL[v.network], currency: 'usdc', external_account_id: ea.id, destination_payment_rail: 'ach', destination_currency: 'usd' })
  if (!la.address) throw apiError('bridge_error', 'Bridge did not return an address for this bank.', 502)
  const last4 = b.account.slice(-4), usable = new Date(Date.now() + Math.max(0, holdHours) * 3600_000)
  await db().query('INSERT INTO wm.crypto_allowlist (client_id, asset, network, address, label, usable_from, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING', [clientId, 'USDC', v.network, la.address, 'Bank ' + b.bank.slice(0, 30) + ' ••' + last4 + ' (US dollars)', usable.toISOString(), userId])
  await saveProvider(clientId, 'bridge', null, null, { banks: [...((p.detail as Record<string, any>).banks ?? []), { external_account_id: ea.id, liquidation_id: la.id, address: la.address, last4, bank: b.bank }] })
  wmAlert(clientId, 'saved a US bank for cashing out (Bridge)', [['Bank', b.bank + ' ••' + last4], ['Usable from', usable.toISOString()]])
  return { ok: true, usable_from: usable.toISOString() }
}
