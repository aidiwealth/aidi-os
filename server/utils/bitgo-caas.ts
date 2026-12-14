// BitGo Crypto-as-a-Service: the default money provider for US customers. Each customer gets their own BitGo account
// (a child enterprise of Aidi's BitGo organisation, with one Go Account), held by BitGo Trust as custodian, in their
// name. Aidi holds none of it; every send starts from the customer's own session.
//   Open:    a child enterprise, then identity verification (Aidi sends the details; BitGo decides), then the Go Account.
//   In:      US dollars by wire to BitGo's bank with the customer's memo, or USDC to their deposit address.
//   Convert: dollars ↔ USDC with a market order in their account.
//   Out:     USDC to a saved address, or dollars to a saved US bank (registered at BitGo, approved by BitGo).
// Server settings: NUXT_BITGO_ACCESS_TOKEN (the CaaS service user's token), NUXT_BITGO_ENV (test | prod),
//   NUXT_BITGO_CAAS_ORG_ID, NUXT_BITGO_EXPRESS_URL (the private BitGo Express service, e.g. http://bitgo-express:3080),
//   NUXT_BITGO_CAAS_PASSPHRASE and NUXT_BITGO_CAAS_ENCRYPTION_CODE (used to create Go Accounts and sign their sends).
// Every call is logged as [bitgo-caas].
const rc = () => useRuntimeConfig() as unknown as Record<string, string>
export const caasReady = () => !!(rc().bitgoAccessToken && rc().bitgoCaasOrgId && rc().bitgoExpressUrl && rc().bitgoCaasPassphrase)
const api = () => (bitgoProd() ? 'https://app.bitgo.com' : 'https://app.bitgo-test.com')
const T = bitgoProd() ? '' : 't'
// Asset ids inside a Go Account: off-chain ("ofc") US dollars and USDC. Base units: cents and millionths.
export const OFC = { USD: 'ofc' + T + 'usd', USDC: 'ofc' + T + 'usdc' }
const FIAT_USD = T + 'fiatusd'
const UNITS: Record<string, number> = { USD: 100, USDC: 1_000_000 }
const toBase = (cur: 'USD' | 'USDC', v: number) => String(Math.round(v * UNITS[cur]!))
const fromBase = (cur: 'USD' | 'USDC', v: string | number) => Number(v || 0) / UNITS[cur]!

async function call<T = any>(where: 'api' | 'express', path: string, method = 'GET', body?: unknown): Promise<T> {
  const url = (where === 'api' ? api() : rc().bitgoExpressUrl!.replace(/\/$/, '')) + path
  const t0 = Date.now()
  let res: Response
  try { res = await fetch(url, { method, headers: { authorization: 'Bearer ' + rc().bitgoAccessToken, 'content-type': 'application/json', accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(25000) }) }
  catch (e) { console.log('[bitgo-caas]', method, path, 'no answer', (e as Error).message); throw apiError('bitgo_error', where === 'express' ? 'BitGo Express did not answer. Check the bitgo-express service.' : 'BitGo did not answer. Try again in a moment.', 504) }
  const text = await res.text(); let j: any = {}; try { j = text ? JSON.parse(text) : {} } catch { j = { error: text.slice(0, 200) } }
  console.log('[bitgo-caas]', method, path.replace(/[0-9a-f]{24,}/g, '…'), res.status, Date.now() - t0 + 'ms', res.ok ? '' : text.slice(0, 300))
  if (!res.ok) throw apiError('bitgo_error', 'BitGo: ' + String(j.error ?? j.message ?? ('HTTP ' + res.status)).slice(0, 200), 502)
  return j as T
}

// Shared with business verification (caas-kyb.ts).
export const caasCall = <T = any>(path: string, method = 'GET', body?: unknown) => call<T>('api', path, method, body)
export const caasEnterprise = (clientId: string) => ensureEnterprise(clientId)

type Detail = { kyb?: Record<string, any>; enterprise?: string; user?: string; identity?: string; kyc_status?: string; kyc_note?: string; ssn_last4?: string; wallet?: string; addresses?: Record<string, string>; memo?: string; deposit?: Record<string, unknown> | null }
async function rowOf(clientId: string) { const p = await providerRow(clientId, 'bitgo_caas'); return { p, d: (p?.detail ?? {}) as Detail } }
const KYC_OK = 'approved'

// The customer's own BitGo account: verification status, account details for wires, banks, and what is still needed.
export async function caasView(clientId: string) {
  const { p, d } = await rowOf(clientId)
  const banks = (await db().query<{ id: string; label: string | null; usable_from: string }>("SELECT id, label, usable_from FROM wm.crypto_allowlist WHERE client_id = $1 AND removed_at IS NULL AND network IN ('bank','wire')", [clientId])).rows
  const kind = (await db().query<{ kind: string }>('SELECT kind FROM wm.clients WHERE id = $1', [clientId])).rows[0]?.kind ?? 'individual'
  return { kind, kyb: kind === 'business' ? kybView(d.kyb) : null, started: !!p, status: p?.status ?? null, kyc_status: d.kyc_status ?? null, kyc_note: d.kyc_note ?? null, ssn_last4: d.ssn_last4 ?? null, open: !!d.wallet, deposit: d.deposit ?? null, memo: d.memo ?? null, banks }
}

// Step 1: the customer's BitGo account (a child enterprise), created once.
async function ensureEnterprise(clientId: string) {
  const { p, d } = await rowOf(clientId)
  if (p?.external_id) return { enterprise: p.external_id, user: d.user! }
  const c = (await db().query<{ email: string | null; kind: string }>('SELECT email, kind FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  if (!c?.email) throw apiError('invalid', 'Add your email to your account first.')
  const r = await call('api', '/api/v2/organization/' + rc().bitgoCaasOrgId + '/enterprise', 'POST', { email: c.email, idempotencyKey: clientId, accountType: c.kind === 'business' ? 'entity' : 'individual', isCaaS: 'true', ...(bitgoProd() ? {} : { fullSandboxKyc: 'true' }) })
  await saveProvider(clientId, 'bitgo_caas', r.enterpriseId, 'started', { enterprise: r.enterpriseId, user: r.userId })
  return { enterprise: r.enterpriseId as string, user: r.userId as string }
}

// Step 2 (people): the identity details BitGo needs, sent once. The SSN or ITIN goes to BitGo only; Aidi keeps the
// last four digits to show what was sent.
export interface KycIn { first: string; middle?: string; last: string; birthdate: string; phone: string; occupation: string; citizenship: string; residence: string; id_country: string; tax_id: string; pep: boolean; street: string; city: string; state: string; zip: string }
export async function caasKyc(clientId: string, k: KycIn) {
  const kind = (await db().query<{ kind: string }>('SELECT kind FROM wm.clients WHERE id = $1', [clientId])).rows[0]?.kind
  if (kind === 'business') throw apiError('invalid', 'Companies are verified with the business form.')
  const { enterprise, user } = await ensureEnterprise(clientId)
  const tax = k.tax_id.replace(/\D/g, '')
  if (k.citizenship === 'US' && !/^\d{9}$/.test(tax)) throw apiError('invalid', 'Enter your 9-digit Social Security number.')
  if (k.residence === 'US' && tax && !/^\d{9}$/.test(tax)) throw apiError('invalid', 'An SSN or ITIN has 9 digits.')
  const r = await call('api', '/api/evs/v1/identity', 'POST', {
    enterpriseId: enterprise, userId: user, organizationId: rc().bitgoCaasOrgId, transactionType: 'institutionalIndividual',
    nameFirst: k.first, nameMiddle: k.middle || undefined, nameLast: k.last, birthdate: k.birthdate, phoneNumber: k.phone, occupation: k.occupation,
    countryOfCitizenship: k.citizenship, countryOfResidence: k.residence, govIdCountryOfIssuance: k.id_country, identificationNumber: tax || undefined, politicallyExposedPerson: k.pep,
    addressStreet1: k.street, addressCity: k.city, addressSubdivision: k.state, addressPostalCode: k.zip, country: k.residence
  })
  await saveProvider(clientId, 'bitgo_caas', null, 'pending', { identity: r.id, kyc_status: r.status ?? 'initiating', ssn_last4: tax ? tax.slice(-4) : null })
  return caasRefresh(clientId)
}

// Where verification stands; once approved, the Go Account and its wire details (bank, account and memo).
export async function caasRefresh(clientId: string) {
  const { p, d } = await rowOf(clientId)
  if (!p?.external_id) return caasView(clientId)
  if (d.kyb?.submitted_at && d.kyc_status !== KYC_OK) d.kyc_status = await kybDecision(clientId)
  if (d.identity && d.kyc_status !== KYC_OK) {
    const r = await call('api', '/api/evs/v1/identity?organizationId=' + rc().bitgoCaasOrgId + '&enterpriseId=' + p.external_id + '&identityId=' + d.identity)
    const id = (Array.isArray(r) ? r[0] : r.identity ?? r) as { status?: string; statusReason?: string }
    await saveProvider(clientId, 'bitgo_caas', null, id.status === KYC_OK ? 'active' : id.status === 'declined' ? 'rejected' : 'pending', { kyc_status: id.status ?? d.kyc_status, kyc_note: id.statusReason ?? null })
    d.kyc_status = id.status ?? d.kyc_status
  }
  if (d.kyc_status === KYC_OK && !d.wallet) {
    const w = await call('express', '/api/v2/ofc/wallet/generate', 'POST', { label: 'Aidi ' + clientId.slice(0, 8), passphrase: rc().bitgoCaasPassphrase, enterprise: p.external_id, type: 'trading', passcodeEncryptionCode: rc().bitgoCaasEncryptionCode || undefined })
    d.wallet = w.wallet?.id ?? w.id
    await saveProvider(clientId, 'bitgo_caas', null, 'active', { wallet: d.wallet })
  }
  if (d.wallet && !d.deposit) {
    const info = await call('api', '/api/v2/bankaccounts/deposit/info?currency=' + FIAT_USD + '&goAccountId=' + d.wallet).catch(() => null)
    const b = (info?.bankAccounts ?? [])[0] as Record<string, string> | undefined
    if (b) await saveProvider(clientId, 'bitgo_caas', null, null, { memo: info.memoId, deposit: { bank_name: b.name, routing: b.routingNumber, account: b.accountNumber, beneficiary: b.ownerName, bank_address: [b.bankAddressLine1, b.bankAddressCityLocality, b.bankAddressStateProvince, b.bankAddressPostalCode].filter(Boolean).join(', '), rails: [b.type ?? 'wire'] } })
  }
  return caasView(clientId)
}

// Balances in the customer's Go Account (dollars and USDC), straight from BitGo.
export async function caasBalances(clientId: string): Promise<{ USD: number; USDC: number }> {
  const { d } = await rowOf(clientId)
  if (!d.wallet) return { USD: 0, USDC: 0 }
  const r = await call('api', '/api/prime/trading/v1/accounts/' + d.wallet + '/balances')
  const list = (r.data ?? r.balances ?? []) as { currencyId?: string; currency?: string; balance?: string; heldBalance?: string; tradableBalance?: string }[]
  const of = (cur: 'USD' | 'USDC') => { const x = list.find((b) => String(b.currencyId ?? b.currency ?? '').toLowerCase() === OFC[cur] || String(b.currency ?? '').toUpperCase() === cur); return x ? Number(x.tradableBalance ?? x.balance ?? 0) : 0 }
  return { USD: of('USD'), USDC: of('USDC') }
}
export async function caasBalance(clientId: string) { return (await caasBalances(clientId)).USDC }

// The USDC deposit address of the customer's Go Account (one, kept).
export const caasChain = () => 'ethereum'
export async function caasAddress(clientId: string): Promise<string> {
  const { d } = await rowOf(clientId)
  if (!d.wallet) throw apiError('invalid', 'Finish verifying with BitGo first.')
  if (d.addresses?.USDC) return d.addresses.USDC
  const a = await call('api', '/api/v2/ofc/wallet/' + d.wallet + '/address', 'POST', { onToken: OFC.USDC })
  await saveProvider(clientId, 'bitgo_caas', null, null, { addresses: { ...(d.addresses ?? {}), USDC: a.address } })
  return a.address as string
}

// Convert dollars ↔ USDC inside the customer's account (a market order; the price is the market's at that moment).
export async function caasConvert(clientId: string, side: 'buy' | 'sell', amount: number, userId: string) {
  const { d } = await rowOf(clientId)
  if (!d.wallet) throw apiError('invalid', 'Finish verifying with BitGo first.')
  if (!(amount >= 1)) throw apiError('invalid', 'The smallest amount is $1.')
  const bal = await caasBalances(clientId)
  if (amount > (side === 'buy' ? bal.USD : bal.USDC)) throw apiError('invalid', 'That is more than your ' + (side === 'buy' ? 'dollar' : 'USDC') + ' balance.')
  // The USDC/USD pair as this account lists it (names differ between BitGo's test and live environments).
  const products = (await call('api', '/api/prime/trading/v1/accounts/' + d.wallet + '/products')).data as { id?: string; name?: string; baseCurrency?: string; quoteCurrency?: string }[] ?? []
  const pair = products.find((x) => /usdc/i.test(String(x.baseCurrency ?? x.name ?? x.id)) && /usd$/i.test(String(x.quoteCurrency ?? (x.name ?? x.id ?? '').split('-')[1] ?? '')))
  if (!pair) throw apiError('bitgo_error', 'Converting between dollars and USDC is not enabled on this BitGo account yet.', 502)
  const name = String(pair.name ?? pair.id), [baseC, quoteC] = name.split('-')
  const o = await call('express', '/api/prime/trading/v1/accounts/' + d.wallet + '/orders', 'POST', { clientOrderId: 'aidi-' + randomToken().slice(0, 16), type: 'market', product: name, side, quantity: String(amount), quantityCurrency: side === 'buy' ? quoteC : baseC })
  await db().query("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, reference, source, detail, created_by) VALUES ($1,$2,'withdrawal',$3,'confirmed',$4,'bitgo_caas',$5,$6)", [clientId, side === 'buy' ? 'USD' : 'USDC', amount, 'caas-order:' + o.id, JSON.stringify({ convert: { side, order: o.id, status: o.status } }), userId])
  return { ok: true, order: o.id, status: o.status }
}

// Save a US bank for dollars out: registered at BitGo for the customer's account (BitGo approves it, usually within
// 48 hours) and, like a new address, it waits before first use.
export async function caasBankAdd(clientId: string, b: { owner: string; bank: string; routing: string; account: string; type: 'checking' | 'savings'; street: string; city: string; state: string; zip: string }, userId: string, holdHours: number, rail: 'ach' | 'wire' = 'ach'): Promise<{ ok: true; usable_from: string; allow_id: string | null }> {
  const { p, d } = await rowOf(clientId)
  if (!p?.external_id || !d.wallet) throw apiError('invalid', 'Finish verifying with BitGo first.')
  if (!/^\d{9}$/.test(b.routing)) throw apiError('invalid', 'The routing number is 9 digits.')
  if (!/^\d{4,17}$/.test(b.account)) throw apiError('invalid', 'Check the account number.')
  const r = await call('api', '/api/v2/bankaccounts', 'POST', { type: rail, name: b.bank, accountNumber: b.account, routingNumber: b.routing, currency: FIAT_USD, enterpriseId: p.external_id, ownerName: b.owner, accountType: b.type === 'savings' ? 'saving' : 'checking', ownerAddressLine1: b.street, ownerAddressCityLocality: b.city, ownerAddressStateProvince: b.state, ownerAddressPostalCode: b.zip, ownerAddressCountryCode: 'US' })
  const last4 = b.account.slice(-4), usable = new Date(Date.now() + Math.max(0, holdHours) * 3600_000)
  const row = (await db().query<{ id: string }>("INSERT INTO wm.crypto_allowlist (client_id, asset, network, address, label, usable_from, created_by) VALUES ($1,'USD',$6,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id", [clientId, 'bank:' + (r.idHash ?? r.id), 'Bank ' + b.bank.slice(0, 30) + ' ••' + last4, usable.toISOString(), userId, rail === 'wire' ? 'wire' : 'bank'])).rows[0]
  wmAlert(clientId, 'saved a US bank for dollars out (BitGo, ' + rail + ')', [['Bank', b.bank + ' ••' + last4], ['Usable from', usable.toISOString()]])
  return { ok: true, usable_from: usable.toISOString(), allow_id: row?.id ?? null }
}

// Send, on the customer's own instruction: USDC to a saved address, or dollars to a saved bank. Built at BitGo, signed
// by Aidi's BitGo Express with the account's key, then released by BitGo under its own approvals.
export async function caasSend(clientId: string, allowId: string, amount: number, userId: string, dailyLimit: number) {
  if (!(amount > 0)) throw apiError('invalid', 'Enter an amount.')
  const { d } = await rowOf(clientId)
  if (!d.wallet) throw apiError('invalid', 'Finish verifying with BitGo first.')
  const a = (await db().query<{ address: string; network: string; usable_from: string; label: string | null; asset: string }>('SELECT address, network, usable_from, label, asset FROM wm.crypto_allowlist WHERE id = $1 AND client_id = $2 AND removed_at IS NULL', [allowId, clientId])).rows[0]
  if (!a) throw apiError('invalid', 'Choose one of your saved addresses or banks.')
  if (new Date(a.usable_from) > new Date()) throw apiError('invalid', 'This can be used from ' + new Date(a.usable_from).toLocaleString('en-GB') + '. New addresses and banks wait before first use, for your safety.')
  const bank = a.network === 'bank' || a.network === 'wire', cur: 'USD' | 'USDC' = bank ? 'USD' : 'USDC'
  const bal = await caasBalances(clientId)
  if (amount > bal[cur]) throw apiError('invalid', 'That is more than your ' + (bank ? 'dollar' : 'USDC') + ' balance.')
  if (dailyLimit > 0 && (await movedToday(clientId)) + amount > dailyLimit) throw apiError('limit', 'That goes over the daily limit of ' + dailyLimit.toLocaleString('en-US') + '.')
  const coin = OFC[cur], to = bank ? a.address.slice(5) : a.address, recipients = [{ address: to, amount: toBase(cur, amount) }]
  const tx = (await db().query<{ id: string }>("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, source, detail, created_by) VALUES ($1,$2,'withdrawal',$3,'pending','bitgo_caas',$4,$5) RETURNING id", [clientId, cur, amount, JSON.stringify({ to: { label: a.label, network: a.network, address: bank ? null : a.address } }), userId])).rows[0]!
  try {
    const built = await call('api', '/api/v2/' + coin + '/wallet/' + d.wallet + '/tx/build', 'POST', { recipients })
    const signed = await call('express', '/api/v2/ofc/signPayload', 'POST', { walletId: d.wallet, walletPassphrase: rc().bitgoCaasPassphrase, payload: built.payload })
    const sent = await call('api', '/api/v2/' + coin + '/wallet/' + d.wallet + '/tx/send', 'POST', { recipients, halfSigned: { payload: built.payload, signature: signed.signature } })
    const tid = sent.transfer?.id ?? sent.txid ?? null
    await db().query("UPDATE wm.wallet_txns SET reference = $2, detail = detail || jsonb_build_object('bitgo', jsonb_build_object('transfer', $2::text, 'state', $3::text)) WHERE id = $1", [tx.id, tid, String(sent.transfer?.state ?? sent.status ?? 'signed')])
    // Dollars to a bank are confirmed on Aidi's side once sent (BitGo still checks them under its own policies).
    if (bank && tid) await call('api', '/api/v2/wallet/' + d.wallet + '/fiatwithdrawals/' + tid + '/confirm', 'PUT', { action: 'APPROVE' }).catch((e) => console.log('[bitgo-caas] confirm', (e as Error).message))
  } catch (e) { await db().query("UPDATE wm.wallet_txns SET status = 'rejected', detail = detail || jsonb_build_object('error', $2::text) WHERE id = $1", [tx.id, (e as Error).message.slice(0, 200)]); throw e }
  wmAlert(clientId, 'sent ' + (bank ? '$' + amount.toLocaleString('en-US') + ' to their bank' : amount.toLocaleString('en-US') + ' USDC'), [['To', a.label ?? a.address]])
  return { ok: true, id: tx.id }
}
// Sends still moving: brought up to date from BitGo (on view).
async function caasSettle(clientId: string) {
  const { d } = await rowOf(clientId)
  if (!d.wallet) return
  const open = (await db().query<{ id: string; reference: string; currency: string }>("SELECT id, reference, currency FROM wm.wallet_txns WHERE client_id = $1 AND source = 'bitgo_caas' AND status = 'pending' AND reference IS NOT NULL", [clientId])).rows
  for (const t of open) {
    try {
      const r = await call('api', '/api/v2/' + OFC[t.currency as 'USD' | 'USDC'] + '/wallet/' + d.wallet + '/transfer/' + t.reference)
      const st = String(r.state ?? '')
      const status = st === 'confirmed' ? 'confirmed' : ['failed', 'rejected', 'removed'].includes(st) ? 'rejected' : 'pending'
      if (status !== 'pending') await db().query("UPDATE wm.wallet_txns SET status = $2, detail = jsonb_set(detail, '{bitgo,state}', to_jsonb($3::text)) WHERE id = $1", [t.id, status, st])
    } catch { /* checked again next time */ }
  }
}

// The money screen for a US customer on BitGo: dollars and USDC; deposits from BitGo's own transfer list.
export async function caasStableView(clientId: string): Promise<Record<string, any>> {
  const { d } = await rowOf(clientId)
  await caasSettle(clientId).catch(() => null)
  const bal = d.wallet ? await caasBalances(clientId).catch(() => ({ USD: 0, USDC: 0 })) : { USD: 0, USDC: 0 }
  const ins = d.wallet ? ((await call('api', '/api/v2/ofc/wallet/' + d.wallet + '/transfer?type=receive&limit=25').catch(() => ({ transfers: [] }))).transfers ?? []) as { id: string; coin: string; value?: number; valueString?: string; baseValue?: number; createdTime?: string; date?: string }[] : []
  const deposits = ins.map((x) => { const cur: 'USD' | 'USDC' = String(x.coin).includes('usdc') ? 'USDC' : 'USD'; return { id: x.id, currency: cur, kind: 'deposit', amount: fromBase(cur, x.baseValue ?? x.valueString ?? x.value ?? 0), status: 'confirmed', source: 'bitgo_caas', detail: {}, created_at: x.createdTime ?? x.date } })
  await keepDeposits(clientId, 'bitgo_caas', deposits)
  const allow = (await db().query("SELECT id, asset, network, address, label, usable_from FROM wm.crypto_allowlist WHERE client_id = $1 AND removed_at IS NULL AND asset IN ('USDC','USD') ORDER BY created_at DESC", [clientId])).rows
  const txns = (await db().query("SELECT id, currency, kind, amount, status, source, detail, created_at FROM wm.wallet_txns WHERE client_id = $1 AND source = 'bitgo_caas' ORDER BY created_at DESC LIMIT 30", [clientId])).rows
  return { held_by: 'bitgo', networks: d.wallet ? [{ id: 'bitgo', asset: 'USDC', network: caasChain(), address: d.addresses?.USDC ?? null }] : [], balances: { USDC: bal.USDC, USD: bal.USD }, allowlist: allow, txns }
}
