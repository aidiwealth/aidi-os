import { STABLE, type Stable } from '~/server/utils/stable'
import { FUND_SOURCES, type FundSrc } from '~/server/utils/trade-fund'
// Wealth client: investing (Alpaca, US), wallet (Fincra virtual accounts), crypto (Busha, Nigeria) and savings plans.
// Client-initiated only: Aidi does not recommend investments.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'wealth_client')
  const id = await wmClientOfUser(user.userId)
  if (!id) throw apiError('not_found', 'Not found', 404)

  const r = await railsFor(id)
  if (getMethod(event) === 'GET') return investView(id)
  const b = await readBody<Record<string, any>>(event)
  const a = String(b?.action ?? '')
  const s = (k: string, max = 200) => (typeof b?.[k] === 'string' ? (b[k] as string).trim().slice(0, max) : '')
  if (a.startsWith('alpaca') && !r.alpaca) throw apiError('off', 'Investing is not switched on for this account yet.', 400)
  if (a.startsWith('fincra') && !r.fincra) throw apiError('off', 'The wallet is not switched on for this account.', 400)
  if (a.startsWith('busha') && !r.busha) throw apiError('off', 'Crypto is not switched on for this account yet.', 400)
  // Stablecoins (USDT/USDC): convert with naira (Busha), deposit address (BitGo), allowlisted withdrawals.
  // Anything unexpected is logged and shown in plain words rather than a bare server error.
  if (a.startsWith('stable_')) try {
    const daily = Number((r.cfg as { stable_daily?: number }).stable_daily ?? 0), hold = Number((r.cfg as { stable_hold_hours?: number }).stable_hold_hours ?? 48)
    const asset = (STABLE as readonly string[]).includes(s('asset')) ? s('asset') as Stable : 'USDT'
    // Nigeria with Busha rails: naira in (Busha account → coins to BitGo), saved banks, cash out (BitGo → Busha → bank).
    if (a.startsWith('stable_ng_')) {
      if (!r.bushaRails) throw apiError('off', 'Naira in and out is not switched on for this account.', 400)
      if (a === 'stable_ng_in') { const out = await nairaIn(id, asset, Number(b.amount), user.userId); await audit({ event, actorUserId: user.userId, action: 'wm.naira_in', objectType: 'wm_client', objectId: id, detail: { asset, ngn: Number(b.amount) } }); return { ok: true, ...out } }
      if (a === 'stable_ng_estimate') return { ok: true, ...(await nairaEstimate(asset, s('dir') === 'out' ? 'out' : 'in', Number(b.amount))) }
      if (a === 'stable_ng_banks') return { ok: true, banks: await ngBanks() }
      if (a === 'stable_ng_resolve') return { ok: true, ...(await ngResolve(s('bank_code', 12), s('account', 12))) }
      if (a === 'stable_ng_bank_add') {
        if (!(await mfaRow(user.userId))?.enabled_at) throw apiError('mfa_required', 'Turn on two-step verification (an authenticator app) in your account first. It protects where your money can go.', 400)
        if (!(await verifySecondFactor(user.userId, s('code', 20)))) throw apiError('invalid', 'That authenticator code is not right.')
        const out = await ngBankAdd(id, s('bank_code', 12), s('account', 12), user.userId); await audit({ event, actorUserId: user.userId, action: 'wm.ng_bank_add', objectType: 'wm_client', objectId: id }); return { ok: true, ...out }
      }
      if (a === 'stable_ng_bank_remove') { await db().query('UPDATE wm.ng_banks SET removed_at = now() WHERE id = $1 AND client_id = $2', [s('bank_id', 40), id]); return { ok: true } }
      if (a === 'stable_ng_out') { const out = await nairaOutRequest(id, asset, s('bank_id', 40), Number(b.amount), user.userId, daily); await audit({ event, actorUserId: user.userId, action: 'wm.naira_out_request', objectType: 'wm_client', objectId: id, detail: { asset, amount: Number(b.amount) } }); return { ok: true, ...out } }
      throw apiError('invalid', 'Unknown action.')
    }
    if ((a === 'stable_quote' || a === 'stable_convert') && !r.convert) throw apiError('off', 'Conversion is not switched on for this account.', 400)
    if (a !== 'stable_quote' && a !== 'stable_convert' && !r.stable) throw apiError('off', 'Stablecoin deposits and withdrawals are not switched on for this account.', 400)
    if (a === 'stable_quote') return { ok: true, quote: await stableQuote(id, s('dir') === 'sell' ? 'sell' : 'buy', asset, Number(b.amount)) }
    if (a === 'stable_convert') { const out = await stableConvert(id, s('token', 40), user.userId, daily); await audit({ event, actorUserId: user.userId, action: 'wm.stable_convert', objectType: 'wm_client', objectId: id, detail: out }); return out }
    if (a === 'stable_address') return { ok: true, address: await clientAddress(id, s('vault_id', 40), !!b.fresh) }
    if (a === 'stable_allow_add') {
      // Adding a withdrawal address needs the client's authenticator code (two-step must be on).
      if (!(await mfaRow(user.userId))?.enabled_at) throw apiError('mfa_required', 'Turn on two-step verification (an authenticator app) in your account first. It protects your withdrawal addresses.', 400)
      if (!(await verifySecondFactor(user.userId, s('code', 20)))) throw apiError('invalid', 'That authenticator code is not right.')
      const out = await allowAdd(id, asset, s('network', 20), s('address', 120), s('label', 80) || null, user.userId, hold); await audit({ event, actorUserId: user.userId, action: 'wm.stable_allow_add', objectType: 'wm_client', objectId: id, detail: { network: s('network', 20), address: s('address', 120) } }); return out }
    if (a === 'stable_allow_remove') { await db().query('UPDATE wm.crypto_allowlist SET removed_at = now() WHERE id = $1 AND client_id = $2', [s('allow_id', 40), id]); return { ok: true } }
    if (a === 'stable_withdraw') { const out = await stableWithdrawRequest(id, asset, s('allow_id', 40), Number(b.amount), user.userId, daily); await audit({ event, actorUserId: user.userId, action: 'wm.stable_withdraw', objectType: 'wm_client', objectId: id, detail: { asset, amount: Number(b.amount) } }); return out }
    throw apiError('invalid', 'Unknown action.')
  } catch (e) {
    if ((e as { statusCode?: number }).statusCode) throw e
    console.error('[stable]', a, (e as Error).stack ?? e)
    throw apiError('stable_error', 'Could not do that: ' + String((e as Error).message ?? e).slice(0, 160), 502)
  }
  // Pay for trading from balances held with Aidi (stablecoins, dollar or naira wallet): server/utils/trade-fund.ts.
  if (a === 'alpaca_fund_quote' || a === 'alpaca_fund') {
    const tf = r.cfg as { trade_fund?: boolean; trade_fund_fee?: number; trade_fund_auto?: number; stable_daily?: number }
    if (!tf.trade_fund) throw apiError('off', 'Paying from your balance is not switched on for this account.', 400)
    if (a === 'alpaca_fund_quote') {
      const src = s('source', 4).toUpperCase()
      if (!(FUND_SOURCES as string[]).includes(src)) throw apiError('invalid', 'Choose where to pay from.')
      return { ok: true, quote: await tradeFundQuote(id, src as FundSrc, Number(b.amount), Number(tf.trade_fund_fee ?? 0)) }
    }
    const out = await tradeFundConfirm(id, s('token', 40), user.userId, Number(tf.trade_fund_auto ?? 0), Number(tf.stable_daily ?? 0))
    await audit({ event, actorUserId: user.userId, action: 'wm.trade_fund', objectType: 'wm_client', objectId: id, detail: out })
    return { ok: true, ...out }
  }
  // US dollars in and out of USDC through Bridge (server/utils/bridge.ts).
  if (a.startsWith('bridge_')) {
    if (!r.bridge) throw apiError('off', 'US dollar transfers are not switched on for this account.', 400)
    if (a === 'bridge_start') { const out = await bridgeStart(id); await audit({ event, actorUserId: user.userId, action: 'wm.bridge_start', objectType: 'wm_client', objectId: id }); return { ok: true, bridge: out } }
    if (a === 'bridge_refresh') return { ok: true, bridge: await bridgeRefresh(id) }
    if (a === 'bridge_bank_add') {
      if (!(await mfaRow(user.userId))?.enabled_at) throw apiError('mfa_required', 'Turn on two-step verification (an authenticator app) in your account first. It protects where your money can go.', 400)
      if (!(await verifySecondFactor(user.userId, s('code', 20)))) throw apiError('invalid', 'That authenticator code is not right.')
      const t = s('type', 10) === 'savings' ? 'savings' : 'checking'
      const out = await bridgeBankAdd(id, { owner: s('owner', 120), bank: s('bank', 80), routing: s('routing', 12).replace(/\D/g, ''), account: s('account', 20).replace(/\D/g, ''), type: t, street: s('street', 120), city: s('city', 60), state: s('state', 30), zip: s('zip', 12) }, user.userId, Number((r.cfg as { stable_hold_hours?: number }).stable_hold_hours ?? 48))
      await audit({ event, actorUserId: user.userId, action: 'wm.bridge_bank_add', objectType: 'wm_client', objectId: id })
      return out
    }
    throw apiError('invalid', 'Unknown action.')
  }
  if (a === 'alpaca_open') {
    if (await providerRow(id, 'alpaca').then((x) => x?.external_id)) throw apiError('exists', 'An investment account is already open.', 409)
    if (!b.agree) throw apiError('invalid', 'Please accept the brokerage customer agreement.')
    const need = ['given_name', 'family_name', 'date_of_birth', 'tax_id', 'phone', 'street', 'city', 'state', 'postal_code']
    if (need.some((k) => !s(k))) throw apiError('invalid', 'Fill in your name, date of birth, Social Security number, phone and address.')
    const now = new Date().toISOString(), ip = ipOrNull(event) ?? '0.0.0.0'
    const agreements = [{ agreement: 'customer_agreement', signed_at: now, ip_address: ip }, ...(b.crypto ? [{ agreement: 'crypto_agreement', signed_at: now, ip_address: ip }] : [])]
    const acct = await alpaca('/v1/accounts', 'POST', { contact: { email_address: r.c.email, phone_number: s('phone'), street_address: [s('street')], city: s('city'), state: s('state', 2).toUpperCase(), postal_code: s('postal_code', 10) },
      identity: { given_name: s('given_name'), family_name: s('family_name'), date_of_birth: s('date_of_birth', 10), tax_id: s('tax_id', 11).replace(/\D/g, '').replace(/^(\d{3})(\d{2})(\d{4})$/, '$1-$2-$3'), tax_id_type: 'USA_SSN', country_of_citizenship: 'USA', country_of_birth: 'USA', country_of_tax_residence: 'USA', funding_source: [s('funding_source') || 'employment_income'] },
      disclosures: { is_control_person: false, is_affiliated_exchange_or_finra: false, is_politically_exposed: false, immediate_family_exposed: false }, agreements, enabled_assets: b.crypto ? ['us_equity', 'crypto'] : ['us_equity'] })
    await saveProvider(id, 'alpaca', acct.id, acct.status ?? 'SUBMITTED', { account_number: acct.account_number ?? null, opened_at: now })
    await db().query("UPDATE wm.clients SET kyc_provider = 'alpaca', kyc_status = CASE WHEN kyc_status = 'verified' THEN kyc_status ELSE 'pending' END, updated_at = now() WHERE id = $1", [id])
    return { ok: true, status: acct.status }
  }
  const acc = a.startsWith('alpaca') ? (await providerRow(id, 'alpaca'))?.external_id : null
  if (a.startsWith('alpaca') && !acc) throw apiError('invalid', 'Open the investment account first.')
  if (a === 'alpaca_order') {
    const sym = s('symbol', 20).toUpperCase(), side = s('side') === 'sell' ? 'sell' : 'buy', crypto = sym.includes('/'), notional = Number(b.notional)
    if (!/^[A-Z.]{1,10}(\/[A-Z]{2,5})?$/.test(sym) || !(notional > 0)) throw apiError('invalid', 'Enter a symbol (e.g. VOO, AAPL or BTC/USD) and an amount.')
    if (side === 'buy') await assertAssetOn(id, crypto ? 'crypto' : 'stocks')
    const o = await alpaca(`/v1/trading/accounts/${acc}/orders`, 'POST', { symbol: sym, notional: notional.toFixed(2), side, type: 'market', time_in_force: crypto ? 'gtc' : 'day' })
    await audit({ event, actorUserId: user.userId, action: 'wm.order', objectType: 'wm_client', objectId: id, detail: { symbol: sym, side, notional } })
    return { ok: true, order: { id: o.id, status: o.status } }
  }
  if (a === 'alpaca_bank') {
    const rel = await alpaca(`/v1/accounts/${acc}/ach_relationships`, 'POST', { account_owner_name: s('account_owner_name', 120), bank_account_type: s('bank_account_type') === 'SAVINGS' ? 'SAVINGS' : 'CHECKING', bank_account_number: s('bank_account_number', 20), bank_routing_number: s('bank_routing_number', 9) })
    return { ok: true, relationship: { id: rel.id, status: rel.status } }
  }
  if (a === 'alpaca_transfer') {
    const amt = Number(b.amount); if (!(amt > 0) || !s('relationship_id')) throw apiError('invalid', 'Choose the bank and amount.')
    const t = await alpaca(`/v1/accounts/${acc}/transfers`, 'POST', { transfer_type: 'ach', relationship_id: s('relationship_id'), amount: amt.toFixed(2), direction: s('direction') === 'OUTGOING' ? 'OUTGOING' : 'INCOMING' })
    await audit({ event, actorUserId: user.userId, action: 'wm.transfer', objectType: 'wm_client', objectId: id, detail: { amount: amt, direction: s('direction') } })
    return { ok: true, transfer: { id: t.id, status: t.status } }
  }
  if (a === 'fincra_ngn') {
    if (r.c.country !== 'NG') throw apiError('invalid', 'Naira accounts are for Nigerian clients.')
    // One naira account per provider: switching to Nomba lets a client with an old Fincra account get a Nomba one.
    if ((await db().query("SELECT 1 FROM wm.virtual_accounts WHERE client_id = $1 AND currency = 'NGN' AND status <> 'declined' AND provider = $2", [id, r.ngnVia])).rowCount) throw apiError('exists', 'The Naira account is already open.', 409)
    if (!r.c.bvn_enc) throw apiError('invalid', 'Complete BVN verification (KYC) first.')
    const k = r.c.kyc_detail as { name?: string }, names = (k.name || r.c.contact_name || r.c.name).split(/\s+/)
    // Nomba: the account number is issued at once, in the client's name, on their verified BVN.
    if (r.ngnVia === 'nomba') {
      const v = await nombaVirtualAccount({ ref: 'wm' + id.replace(/-/g, ''), name: k.name || r.c.contact_name || r.c.name, bvn: decryptText(r.c.bvn_enc) })
      const acct = { accountNumber: v.bankAccountNumber, bankName: v.bankName, accountName: v.bankAccountName || v.accountName, accountRef: v.accountRef }
      await db().query("INSERT INTO wm.virtual_accounts (client_id, currency, fincra_id, status, account, provider, account_number) VALUES ($1,'NGN',NULL,'issued',$2,'nomba',$3) ON CONFLICT (client_id, currency) DO UPDATE SET fincra_id = NULL, status = 'issued', account = EXCLUDED.account, provider = 'nomba', account_number = EXCLUDED.account_number, reason = NULL, updated_at = now()", [id, JSON.stringify(acct), v.bankAccountNumber])
      await audit({ event, actorUserId: user.userId, action: 'wm.virtual_account', objectType: 'wm_client', objectId: id, detail: { provider: 'nomba', currency: 'NGN' } })
      return { ok: true, status: 'issued' }
    }
    const v = await fincra('/profile/virtual-accounts/requests', 'POST', { currency: 'NGN', accountType: 'individual', KYCInformation: { firstName: names[0], lastName: names[names.length - 1], email: r.c.email ?? undefined, bvn: decryptText(r.c.bvn_enc) }, merchantReference: 'wm-' + id.slice(0, 8) + '-ngn' })
    const d = v.data ?? {}
    await db().query("INSERT INTO wm.virtual_accounts (client_id, currency, fincra_id, status, account) VALUES ($1,'NGN',$2,$3,$4) ON CONFLICT (client_id, currency) DO UPDATE SET fincra_id = EXCLUDED.fincra_id, status = EXCLUDED.status, account = EXCLUDED.account, reason = NULL, updated_at = now()", [id, d._id ?? d.id ?? null, d.status ?? 'pending', JSON.stringify(d.accountInformation ?? {})])
    return { ok: true, status: d.status }
  }
  if (a === 'fincra_usd') {
    if ((await db().query("SELECT 1 FROM wm.virtual_accounts WHERE client_id = $1 AND currency = 'USD' AND status <> 'declined'", [id])).rowCount) throw apiError('exists', 'A USD account has already been requested.', 409)
    const need = ['first_name', 'last_name', 'birth_date', 'phone', 'nationality', 'occupation', 'employment_status', 'source_of_income', 'street', 'number', 'city', 'state', 'zip', 'country', 'doc_number', 'doc_issued', 'doc_expiry', 'income_lower', 'income_upper']
    if (need.some((x) => !s(x))) throw apiError('invalid', 'Fill in every field, including passport details and address.')
    const docs = (await db().query<{ kind: string; storage_key: string }>("SELECT p.kind, d.storage_key FROM wm.profile_docs p JOIN core.documents d ON d.id = p.document_id WHERE p.client_id = $1 AND p.kind IN ('passport','proof_of_address') ORDER BY p.created_at DESC", [id])).rows
    const passport = docs.find((x) => x.kind === 'passport'), proof = docs.find((x) => x.kind === 'proof_of_address')
    if (!passport || !proof) throw apiError('invalid', 'Upload a passport and a proof of address from the last 3 months (utility bill or bank statement) first.')
    const url = async (key: string) => signedGetUrl({ key, filename: key.split('/').pop() ?? 'document', seconds: 7 * 24 * 3600 })
    const tax = s('tax_country', 2).toUpperCase() || (r.c.country === 'US' ? 'US' : 'NG')
    const v = await fincra('/profile/virtual-accounts/requests', 'POST', { currency: 'USD', accountType: 'individual', meansOfId: [await url(passport.storage_key)], utilityBill: await url(proof.storage_key), bankStatement: await url(proof.storage_key), merchantReference: 'wm-' + id.slice(0, 8) + '-usd',
      KYCInformation: { firstName: s('first_name'), lastName: s('last_name'), email: r.c.email, phone: s('phone', 30), birthDate: s('birth_date', 10), nationality: s('nationality', 2).toUpperCase(), occupation: s('occupation'), employmentStatus: s('employment_status'), sourceOfIncome: s('source_of_income'), accountDesignation: 'Personal savings and investments', taxCountry: tax, ...(tax === 'US' ? { taxNumber: s('tax_number', 20) } : {}),
        incomeBand: { lower: s('income_lower', 20), upper: s('income_upper', 20) }, address: { street: s('street'), number: s('number', 20), city: s('city'), state: s('state'), zip: s('zip', 12), countryOfResidence: s('country', 2).toUpperCase() },
        document: { type: 'passport', number: s('doc_number', 30), issuedCountryCode: s('doc_country', 2).toUpperCase() || s('nationality', 2).toUpperCase(), issuedBy: 'government', issuedDate: s('doc_issued', 10), expirationDate: s('doc_expiry', 10) } },
      monthlyTransactionCount: s('monthly_count', 10) || '5', monthlyTransactionVolume: s('monthly_volume', 20) || '5000' })
    const d = v.data ?? {}
    await db().query("INSERT INTO wm.virtual_accounts (client_id, currency, fincra_id, status) VALUES ($1,'USD',$2,$3) ON CONFLICT (client_id, currency) DO UPDATE SET fincra_id = EXCLUDED.fincra_id, status = EXCLUDED.status, reason = NULL, account = '{}'::jsonb, updated_at = now()", [id, d._id ?? d.id ?? null, d.status ?? 'pending'])
    return { ok: true, status: d.status ?? 'pending' }
  }
  // Nomba: the bank list and the account-name check for naira withdrawals.
  if (a === 'nomba_banks') { if (r.ngnVia !== 'nomba') return { banks: [] }; return { banks: await nombaBanks() } }
  if (a === 'nomba_lookup') {
    if (r.ngnVia !== 'nomba') throw apiError('invalid', 'Not available.')
    const num = s('account_number', 10), code = s('bank_code', 8)
    if (!/^\d{10}$/.test(num) || !code) throw apiError('invalid', 'Enter the 10-digit account number and choose the bank.')
    return { account_name: await nombaLookup(num, code) }
  }
  if (a === 'fincra_withdraw') {
    const cur = s('currency') === 'USD' ? 'USD' : 'NGN', amt = Number(b.amount)
    // Naira through Nomba: a checked bank account (code + number, name from the bank), paid out by Nomba.
    const viaNomba = cur === 'NGN' && r.ngnVia === 'nomba'
    let detail: Record<string, unknown>
    if (viaNomba) {
      const num = s('account_number', 10), code = s('bank_code', 8)
      if (!(amt > 0) || !/^\d{10}$/.test(num) || !code) throw apiError('invalid', 'Enter the amount, choose the bank and enter the 10-digit account number.')
      const bank = (await nombaBanks()).find((x) => x.code === code)
      if (!bank) throw apiError('invalid', 'Choose the bank from the list.')
      const name = await nombaLookup(num, code)
      detail = { bank: { code, name: bank.name, number: num, account_name: name }, bank_details: name + ' · ' + bank.name + ' · ' + num }
    } else {
      if (!(amt > 0) || !s('bank_details', 500)) throw apiError('invalid', 'Enter the amount and the bank account to pay into.')
      detail = { bank_details: s('bank_details', 500) }
    }
    // Available = confirmed money less withdrawals already asked for and not yet settled.
    const bal = Number((await db().query<{ b: string }>("SELECT coalesce(sum(CASE WHEN status = 'confirmed' THEN (CASE WHEN kind IN ('withdrawal','fee') THEN -amount ELSE amount END) WHEN status = 'requested' AND kind = 'withdrawal' THEN -amount ELSE 0 END), 0)::text AS b FROM wm.wallet_txns WHERE client_id = $1 AND currency = $2", [id, cur])).rows[0]?.b ?? 0)
    if (amt > bal) throw apiError('invalid', 'That is more than your available balance.')
    const tx = (await db().query<{ id: string }>("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, source, detail, created_by) VALUES ($1,$2,'withdrawal',$3,'requested','request',$4,$5) RETURNING id", [id, cur, amt, JSON.stringify(detail), user.userId])).rows[0]!
    // Up to the admin's auto-pay limit (Wealth settings → Nomba), it is paid at once; above it, staff approve it.
    const auto = Number((r.cfg as { nomba_auto?: number }).nomba_auto ?? 0)
    if (viaNomba && auto > 0 && amt <= auto) {
      try { const p = await payWithdrawal(tx.id, user.userId); return { ok: true, paid: p.state } } catch { /* left for staff to pay */ }
    }
    wmAlert(id, 'asked to withdraw ' + (cur === 'NGN' ? '₦' : '$') + amt.toLocaleString('en-US'), [['Action', viaNomba ? 'Approve and pay it from Wealth → client → Wallet (Pay via Nomba)' : 'Pay out from their wallet']])
    return { ok: true }
  }

  if (a === 'busha_quote' || a === 'busha_trade') {
    const asset = s('asset', 10).toUpperCase(), side = s('side') === 'sell' ? 'sell' : 'buy', amount = Number(b.amount)
    if (!/^[A-Z]{2,6}$/.test(asset) || !(amount > 0)) throw apiError('invalid', 'Choose the coin and amount.')
    if (side === 'buy') await assertAssetOn(id, 'crypto')
    const q = await busha('/v1/quotes', 'POST', side === 'buy' ? { source_currency: 'NGN', target_currency: asset, source_amount: String(amount) } : { source_currency: asset, target_currency: 'NGN', source_amount: String(amount) })
    if (a === 'busha_quote') return { ok: true, quote: q.data ?? q }
    const t = await busha('/v1/transfers', 'POST', { quote_id: (q.data ?? q).id })
    const units = Number((q.data ?? q).target_amount ?? 0), ngn = side === 'buy' ? amount : Number((q.data ?? q).target_amount ?? 0)
    await db().query("INSERT INTO wealth.holdings (entity_id, client_name, section, category, name, platform, currency, cost, current_value, status, as_of, notes, meta, in_nav, in_aum, wm_client_id, created_by) SELECT entity_id, name, 'client', 'crypto', $2, 'Busha', 'NGN', $3, $3, 'active', current_date, $4, $5, false, true, id, $6 FROM wm.clients WHERE id = $1",
      [id, asset + (side === 'buy' ? ' (bought)' : ' (sold)'), ngn, 'Busha ' + side + ' · ' + ((t.data ?? t).id ?? ''), JSON.stringify({ symbol: asset, units: side === 'buy' ? units : -amount, busha_ref: (t.data ?? t).id ?? null }), user.userId])
    await audit({ event, actorUserId: user.userId, action: 'wm.busha_' + side, objectType: 'wm_client', objectId: id, detail: { asset, amount } })
    return { ok: true, trade: t.data ?? t }
  }
  if (a === 'savings_request') {
    if (!r.savings) throw apiError('off', 'Savings plans are not switched on for this account.', 400)
    if (s('kind') !== 'withdrawal') await assertAssetOn(id, 'savings')
    const plan = s('plan_id'), amt = Number(b.amount), kind = s('kind') === 'withdrawal' ? 'withdrawal' : 'deposit'
    if (!(amt > 0) || !(await db().query('SELECT 1 FROM wm.savings_plans WHERE id = $1 AND client_id = $2', [plan, id])).rowCount) throw apiError('invalid', 'Choose the plan and amount.')
    await db().query("INSERT INTO wm.savings_txns (plan_id, kind, amount, status, note, created_by) VALUES ($1,$2,$3,'requested',$4,$5)", [plan, kind, amt, s('note', 300) || null, user.userId])
    wmAlert(id, 'asked for a savings ' + kind + ' of ' + amt.toLocaleString('en-US'))
    return { ok: true }
  }
  throw apiError('invalid', 'Unknown action.')
})
