// Nigeria: naira in and out through Busha, with every client's coins kept in Aidi's BitGo vaults (Busha holds nothing).
// In:  the client asks to add naira for USDT/USDC; Busha gives a bank account for that one deposit, converts what
//      arrives and sends the coins to the vault's Busha receiving address. The client's coins show as "arriving" until
//      Busha reports them delivered.
// Out: the client asks to cash out to a saved Nigerian bank; on approval Busha gives a deposit address for that
//      sale, BitGo sends the coins there, and Busha pays the naira to the bank.
// Busha status comes from its webhook (/api/public/webhooks/busha) and, as a fallback, a check when the client looks.

const NET: Record<string, string> = { tron: 'TRX', ethereum: 'ETH', bsc: 'BSC', polygon: 'MATIC', solana: 'SOL', base: 'BASE', arbitrum: 'ARB' }
const bnet = (v: Vault) => v.busha_network || NET[v.network] || v.network.toUpperCase()
const data = (r: any) => (r?.data ?? r) as Record<string, any>

// The vault Busha delivers a coin to (USDT on Tron first, as it's cheapest), and its one receiving address.
async function vaultFor(asset: string) {
  const vs = (await activeVaults()).filter((v) => v.asset === asset)
  return vs.find((v) => v.network === 'tron') ?? vs[0] ?? null
}
async function inbound(v: Vault) {
  if (v.busha_inbound) return v.busha_inbound
  const a = await bitgoNewAddress(v, 'busha-inbound')
  await db().query('UPDATE wm.crypto_vaults SET busha_inbound = $2 WHERE id = $1 AND busha_inbound IS NULL', [v.id, a])
  return (await db().query<{ busha_inbound: string }>('SELECT busha_inbound FROM wm.crypto_vaults WHERE id = $1', [v.id])).rows[0]!.busha_inbound
}

// Add naira → coins in BitGo. Returns the bank account to pay into and the coins expected.
export async function nairaIn(clientId: string, asset: Stable, ngn: number, userId: string) {
  if (!(ngn >= 1000)) throw apiError('invalid', 'The smallest amount is ₦1,000.')
  const v = await vaultFor(asset)
  if (!v) throw apiError('invalid', asset + ' is not set up yet.')
  const to = await inbound(v)
  const q = data(await busha('/v1/quotes', 'POST', { source_currency: 'NGN', target_currency: asset, source_amount: String(ngn), pay_in: { type: 'temporary_bank_account' }, pay_out: { type: 'address', address: to, network: bnet(v) } }))
  if (!q.id) throw apiError('busha_error', 'Busha did not return a price. Try again in a moment.', 502)
  const t = data(await busha('/v1/transfers', 'POST', { quote_id: q.id }))
  const acct = (t.pay_in?.recipient_details ?? {}) as Record<string, string>
  if (!t.id || !acct.account_number) throw apiError('busha_error', 'Busha did not return an account to pay into. Try again in a moment.', 502)
  const get = Number(t.target_amount ?? q.target_amount ?? 0)
  const detail = { busha: { transfer: t.id, state: 'awaiting_naira', ngn, account: { bank: acct.bank_name, number: acct.account_number, name: acct.account_name }, expires_at: t.pay_in?.expires_at ?? null, network: v.network } }
  await db().query("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, reference, source, detail, created_by) VALUES ($1,$2,'deposit',$3,'pending',$4,'busha',$5,$6)", [clientId, asset, get, 'busha:' + t.id, JSON.stringify(detail), userId])
  return { transfer: t.id, pay: ngn, get, account: detail.busha.account, expires_at: detail.busha.expires_at }
}

// A price only (nothing is created): what naira buys, or what coins pay, before the client commits.
export async function nairaEstimate(asset: Stable, dir: 'in' | 'out', amount: number) {
  if (!(amount > 0)) throw apiError('invalid', 'Enter an amount.')
  const q = data(await busha('/v1/quotes', 'POST', dir === 'in' ? { source_currency: 'NGN', target_currency: asset, source_amount: String(amount) } : { source_currency: asset, target_currency: 'NGN', source_amount: String(amount) }))
  const fees = ((q.fees ?? []) as { amount?: { amount?: string } | string; currency?: string }[]).reduce((s, f) => s + Number(typeof f.amount === 'object' ? f.amount?.amount : f.amount) || 0, 0)
  const pay = Number(q.source_amount ?? amount), get = Number(q.target_amount ?? 0)
  return { pay, get, fee: fees, rate: dir === 'in' ? (get ? pay / get : 0) : (pay ? get / pay : 0) }
}
// Nigerian banks (Busha's list, kept for a day), account-name check, and saving a client's bank as a Busha recipient.
let banksCache: { at: number; list: { name: string; code: string }[] } | null = null
export async function ngBanks() {
  if (banksCache && Date.now() - banksCache.at < 86_400_000) return banksCache.list
  const r = await busha('/v1/banks?country=NG&currency=NGN')
  const list = ((data(r) as unknown as { name: string; code: string }[]) ?? []).map((b) => ({ name: b.name, code: b.code })).sort((a, b) => a.name.localeCompare(b.name))
  banksCache = { at: Date.now(), list }; return list
}
export async function ngResolve(bankCode: string, account: string) {
  if (!/^\d{10}$/.test(account)) throw apiError('invalid', 'A Nigerian account number is 10 digits.')
  const r = data(await busha('/v1/recipients/resolve-bank-account', 'POST', { currency_id: 'NGN', country_id: 'NG', channel: 'bank_transfer', bank_code: bankCode, account_number: account }))
  if (!r.account_name) throw apiError('invalid', 'That account could not be found. Check the bank and number.')
  return { account_name: String(r.account_name), bank_name: r.bank_name ? String(r.bank_name) : null }
}
export async function ngBankAdd(clientId: string, bankCode: string, account: string, userId: string) {
  const bank = (await ngBanks()).find((b) => b.code === bankCode)
  if (!bank) throw apiError('invalid', 'Choose your bank.')
  const r = await ngResolve(bankCode, account)
  const rec = data(await busha('/v1/recipients', 'POST', { currency: 'NGN', country_code: 'NG', type: 'ngn_bank', bank_name: bank.name, bank_code: bankCode, account_number: account, account_name: r.account_name }))
  if (!rec.id) throw apiError('busha_error', 'Busha did not save the bank. Try again.', 502)
  const row = (await db().query<{ id: string }>('INSERT INTO wm.ng_banks (client_id, busha_recipient_id, bank_name, bank_code, account_last4, account_name, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [clientId, rec.id, bank.name, bankCode, account.slice(-4), r.account_name, userId])).rows[0]!
  wmAlert(clientId, 'saved a Nigerian bank for cashing out', [['Bank', bank.name + ' ••' + account.slice(-4)], ['Name', r.account_name]])
  return { id: row.id, account_name: r.account_name }
}

// Ask to cash out coins to a saved Nigerian bank. Staff approve it (or it goes straight through under the limit).
export async function nairaOutRequest(clientId: string, asset: Stable, bankId: string, amount: number, userId: string, dailyLimit: number) {
  if (!(amount >= 1)) throw apiError('invalid', 'Enter an amount.')
  const b = (await db().query<{ id: string; bank_name: string; account_last4: string; account_name: string }>('SELECT id, bank_name, account_last4, account_name FROM wm.ng_banks WHERE id = $1 AND client_id = $2 AND removed_at IS NULL', [bankId, clientId])).rows[0]
  if (!b) throw apiError('invalid', 'Choose one of your saved banks.')
  if (amount > await walletAvailable(clientId, asset)) throw apiError('invalid', 'That is more than your available ' + asset + '.')
  if (dailyLimit > 0 && (await movedToday(clientId)) + amount > dailyLimit) throw apiError('limit', 'That goes over the daily limit of ' + dailyLimit.toLocaleString('en-US') + ' in stablecoins.')
  const detail = { cashout: { bank_id: b.id, bank: b.bank_name, last4: b.account_last4, name: b.account_name } }
  const row = (await db().query<{ id: string }>("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, source, detail, created_by) VALUES ($1,$2,'withdrawal',$3,'requested','busha',$4,$5) RETURNING id", [clientId, asset, amount, JSON.stringify(detail), userId])).rows[0]!
  wmAlert(clientId, 'asked to cash out ' + amount + ' ' + asset + ' to ' + b.bank_name + ' ••' + b.account_last4, [['Action', 'Approve in Wealth → client → Accounts → Stablecoins (Cash out via Busha)']])
  return { id: row.id }
}

// Approve a cash-out: Busha prices the sale and gives an address; BitGo sends the coins there (BitGo's own approvals
// still apply); Busha then pays the naira to the bank.
export async function nairaOutSend(txnId: string, by: string) {
  const t = (await db().query<{ client_id: string; currency: string; amount: string; detail: Record<string, any> }>(
    "UPDATE wm.wallet_txns SET detail = detail || jsonb_build_object('busha', jsonb_build_object('state', 'pricing', 'by', $2::text)) WHERE id = $1 AND kind = 'withdrawal' AND status = 'requested' AND detail ? 'cashout' AND NOT (detail ? 'busha') RETURNING client_id, currency, amount, detail", [txnId, by])).rows[0]
  if (!t) throw apiError('invalid', 'This cash-out has already been handled.', 409)
  try {
    const v = await vaultFor(t.currency)
    if (!v) throw apiError('invalid', t.currency + ' is not set up.')
    const rec = (await db().query<{ busha_recipient_id: string }>('SELECT busha_recipient_id FROM wm.ng_banks WHERE id = $1', [t.detail.cashout.bank_id])).rows[0]
    if (!rec) throw apiError('invalid', 'The bank is no longer saved.')
    const q = data(await busha('/v1/quotes', 'POST', { source_currency: t.currency, target_currency: 'NGN', source_amount: String(Number(t.amount)), pay_in: { type: 'address', network: bnet(v) }, pay_out: { type: 'bank_transfer', recipient_id: rec.busha_recipient_id } }))
    const tr = data(await busha('/v1/transfers', 'POST', { quote_id: q.id }))
    const addr = tr.pay_in?.address
    if (!tr.id || !addr) throw apiError('busha_error', 'Busha did not return an address for this sale.', 502)
    await db().query("UPDATE wm.wallet_txns SET reference = $2, detail = detail || jsonb_build_object('crypto', jsonb_build_object('network', $3::text, 'address', $4::text), 'busha', jsonb_build_object('transfer', $5::text, 'state', 'awaiting_coins', 'ngn', $6::numeric, 'by', $7::text)) WHERE id = $1", [txnId, 'busha:' + tr.id, v.network, addr, tr.id, Number(tr.target_amount ?? q.target_amount ?? 0), by])
    const s = await stableSend(txnId, by)
    await moneyFee(t.client_id, t.currency, Number(t.amount), 'Conversion fee (cash out)', txnId)
    return { state: s.state, ngn: Number(tr.target_amount ?? q.target_amount ?? 0) }
  } catch (e) {
    await db().query("UPDATE wm.wallet_txns SET detail = (detail - 'busha') || jsonb_build_object('busha_error', $2::text) WHERE id = $1 AND NOT (detail ? 'bitgo')", [txnId, String((e as Error).message ?? e).slice(0, 300)])
    throw e
  }
}

// Apply a Busha transfer status (webhook or check): deposits become spendable when delivered; cash-outs note payment.
export async function bushaApply(transferId: string, status: string, d: Record<string, any> = {}) {
  const st = status.toLowerCase()
  const t = (await db().query<{ id: string; client_id: string; kind: string; status: string; detail: Record<string, any> }>("SELECT id, client_id, kind, status, detail FROM wm.wallet_txns WHERE source = 'busha' AND detail->'busha'->>'transfer' = $1", [transferId])).rows[0]
  if (!t) return false
  const done = ['completed', 'funds_delivered'].includes(st), bad = ['failed', 'cancelled', 'canceled', 'expired', 'funds_refunded', 'funds_not_delivered'].includes(st)
  if (t.kind === 'deposit' && t.status === 'pending') {
    if (done) { const u = await db().query<{ currency: string; amount: string }>("UPDATE wm.wallet_txns SET status = 'confirmed', amount = coalesce($2::numeric, amount), detail = jsonb_set(detail, '{busha,state}', '\"delivered\"') WHERE id = $1 AND status = 'pending' RETURNING currency, amount::text", [t.id, d.target_amount != null ? String(d.target_amount) : null]); const x = u.rows[0]; if (x) await moneyFee(t.client_id, x.currency, Number(x.amount), 'Conversion fee (naira in)', t.id) }
    else if (bad) await db().query("UPDATE wm.wallet_txns SET status = 'rejected', detail = jsonb_set(detail, '{busha,state}', to_jsonb($2::text)) WHERE id = $1", [t.id, st])
    else await db().query("UPDATE wm.wallet_txns SET detail = jsonb_set(detail, '{busha,state}', to_jsonb($2::text)) WHERE id = $1", [t.id, st === 'funds_received' ? 'naira_received' : st])
  } else if (t.kind === 'withdrawal') {
    await db().query("UPDATE wm.wallet_txns SET detail = jsonb_set(detail, '{busha,state}', to_jsonb($2::text)) WHERE id = $1", [t.id, done ? 'paid' : bad ? 'failed:' + st : st])
    if (bad) wmAlert(t.client_id, 'cash-out: Busha could not complete it (' + st + ')', [['Transfer', transferId]])
  }
  return true
}
// Fallback when a webhook was missed: check this client's open Busha transfers (at most a few, each a minute apart).
const checked = new Map<string, number>()
export async function bushaCheck(clientId: string) {
  const open = (await db().query<{ t: string }>("SELECT detail->'busha'->>'transfer' AS t FROM wm.wallet_txns WHERE client_id = $1 AND source = 'busha' AND detail ? 'busha' AND ((kind = 'deposit' AND status = 'pending') OR (kind = 'withdrawal' AND coalesce(detail->'busha'->>'state', '') NOT IN ('paid') AND coalesce(detail->'busha'->>'state', '') NOT LIKE 'failed%')) AND created_at > now() - interval '3 days' ORDER BY created_at DESC LIMIT 5", [clientId])).rows
  for (const { t } of open) {
    if (!t || (checked.get(t) ?? 0) > Date.now() - 60_000) continue
    checked.set(t, Date.now())
    try { const x = data(await busha('/v1/transfers/' + encodeURIComponent(t))); if (x.status) await bushaApply(t, String(x.status), x) } catch (e) { console.error('[busha] check', t, (e as Error).message) }
  }
}

// What the Stablecoins screen needs for Nigeria on Busha.
export async function bushaRailsView(clientId: string) {
  const banks = (await db().query('SELECT id, bank_name, account_last4, account_name FROM wm.ng_banks WHERE client_id = $1 AND removed_at IS NULL ORDER BY created_at', [clientId])).rows
  const open = (await db().query("SELECT id, currency, amount, status, detail, created_at FROM wm.wallet_txns WHERE client_id = $1 AND source = 'busha' AND kind = 'deposit' AND (status = 'pending' OR (status = 'confirmed' AND created_at > now() - interval '30 minutes')) AND created_at > now() - interval '1 day' ORDER BY created_at DESC LIMIT 1", [clientId])).rows[0] ?? null
  return { banks, open }
}
