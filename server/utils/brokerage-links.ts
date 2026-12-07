// Brokerage connections (Plaid Investments): each position and each account's cash becomes a line in Investments &
// AUM, valued at the brokerage's own price. Lines are keyed plaid:<connection>:<account>:<security|cash>; a position
// that disappears is marked sold. Owner: a company (family NAV) or a wealth client (the family's own account counts as
// Aidi Wealth: Main Fund, any other client as client assets). A Plaid account linked to a Public markets account feeds
// that account instead (its positions and cash, priced like any other account), so it is never counted twice; only
// holdings we cannot price (no ticker) stay as lines of their own.
interface PlaidAcct { account_id: string; name: string; official_name?: string | null; mask?: string | null; type: string; subtype?: string | null; balances: { current?: number | null; available?: number | null; iso_currency_code?: string | null } }
interface PlaidHolding { account_id: string; security_id: string; quantity: number; cost_basis?: number | null; institution_value?: number | null; institution_price?: number | null; iso_currency_code?: string | null }
interface PlaidSec { security_id: string; name?: string | null; ticker_symbol?: string | null; type?: string | null; is_cash_equivalent?: boolean | null }

const RETIRE = /ira|401|403|457|roth|pension|retirement|keogh|sep|simple|thrift|tsp/i
const category = (acct: PlaidAcct, s: PlaidSec | undefined) => {
  if (RETIRE.test(acct.subtype ?? '')) return 'retirement'
  if (!s || s.is_cash_equivalent || s.type === 'cash') return 'cash'
  if (s.type === 'cryptocurrency') return 'crypto'
  if (s.type === 'fixed income') return 'bonds'
  if (s.type === 'mutual fund') return 'fund'
  return 'public_securities'
}

export async function syncBrokerage(linkId: string): Promise<number> {
  const l = (await db().query<{ id: string; access_token_enc: string; institution: string | null; entity_id: string | null; wm_client_id: string | null }>(
    'SELECT id, access_token_enc, institution, entity_id, wm_client_id FROM wealth.brokerage_links WHERE id = $1', [linkId])).rows[0]
  if (!l) return 0
  try {
    // Finvry companies: balances only (Plaid /accounts/get), shown in Banking → Investments; nothing else is read.
    if ((await currentOrg())?.kind === 'company') {
      const b = await plaid<{ accounts: PlaidAcct[] }>('/accounts/get', { access_token: decryptText(l.access_token_enc) })
      const inv = b.accounts.filter((x) => x.type === 'investment' || x.type === 'brokerage')
      await db().query("UPDATE wealth.brokerage_links SET accounts = $2, status = 'active', error = NULL, last_sync = now(), positions = $3 WHERE id = $1",
        [l.id, JSON.stringify(inv.map((a) => ({ account_id: a.account_id, name: (a.official_name || a.name) + (a.mask ? ' ··' + a.mask : ''), subtype: a.subtype ?? null, balance: a.balances.current ?? null, currency: a.balances.iso_currency_code ?? 'USD' }))), inv.length])
      return inv.length
    }
    const r = await plaid<{ accounts: PlaidAcct[]; holdings: PlaidHolding[]; securities: PlaidSec[] }>('/investments/holdings/get', { access_token: decryptText(l.access_token_enc) })
    const client = l.wm_client_id ? (await db().query<{ name: string; house: boolean; entity_id: string | null }>('SELECT name, house, entity_id FROM wm.clients WHERE id = $1', [l.wm_client_id])).rows[0] : undefined
    const section = client ? (client.house ? 'wealth' : 'client') : 'family'
    const inNav = !client || client.house
    const sec = new Map(r.securities.map((s) => [s.security_id, s]))
    const seen: string[] = []
    const invest = r.accounts.filter((x) => x.type === 'investment' || x.type === 'brokerage')
    await db().query('UPDATE wealth.brokerage_links SET accounts = $2 WHERE id = $1', [l.id, JSON.stringify(invest.map((a) => ({ account_id: a.account_id, name: (a.official_name || a.name) + (a.mask ? ' ··' + a.mask : ''), subtype: a.subtype ?? null, balance: a.balances.current ?? null, currency: a.balances.iso_currency_code ?? 'USD' })))])
    const linked = new Map((await db().query<{ id: string; plaid_account_id: string }>("SELECT id, plaid_account_id FROM markets.accounts WHERE plaid_link_id = $1 AND status = 'active'", [l.id])).rows.map((x) => [x.plaid_account_id, x.id]))
    const put = async (key: string, cat: string, name: string, cur: string, cost: number | null, value: number, meta: Record<string, unknown>) => {
      seen.push(key)
      const have = (await db().query<{ id: string }>('SELECT id FROM wealth.holdings WHERE import_key = $1', [key])).rows[0]
      if (have) await db().query("UPDATE wealth.holdings SET name = $2, category = $3, platform = $4, currency = $5, cost = $6, current_value = $7, status = 'active', as_of = current_date, meta = meta || $8::jsonb, section = $9, entity_id = coalesce($10, entity_id), wm_client_id = $11, client_name = $12, updated_at = now() WHERE id = $1",
        [have.id, name.slice(0, 200), cat, l.institution, cur, cost, Math.round(value * 100) / 100, JSON.stringify(meta), section, client?.entity_id ?? l.entity_id, l.wm_client_id, client?.name ?? null])
      else await db().query("INSERT INTO wealth.holdings (entity_id, client_name, wm_client_id, section, category, name, platform, currency, cost, current_value, status, as_of, meta, in_nav, in_aum, import_key) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'active',current_date,$11,$12,true,$13)",
        [client?.entity_id ?? l.entity_id, client?.name ?? null, l.wm_client_id, section, cat, name.slice(0, 200), l.institution, cur, cost, Math.round(value * 100) / 100, JSON.stringify(meta), inNav, key])
    }
    // Plaid accounts now entered by hand on a Public markets account: left to that account.
    const manual = new Set((await db().query<{ plaid_account_id: string }>("SELECT plaid_account_id FROM markets.accounts WHERE plaid_link_id IS NULL AND plaid_account_id IS NOT NULL AND status = 'active'")).rows.map((x) => x.plaid_account_id))
    for (const a of invest) {
      if (manual.has(a.account_id)) continue
      const acctName = (a.official_name || a.name) + (a.mask ? ' ··' + a.mask : '')
      const hs = r.holdings.filter((h) => h.account_id === a.account_id)
      let held = 0
      const mkt = linked.get(a.account_id)
      if (mkt) {
        // Feeds a Public markets account: priced positions and cash go there; anything we cannot price stays a line.
        const rows: { symbol: string; qty: number; cost: number }[] = []
        let cashIn = 0, total = 0
        for (const h of hs) {
          const s = sec.get(h.security_id), value = h.institution_value ?? (h.institution_price ?? 0) * h.quantity
          total += value
          if (!s || s.is_cash_equivalent || s.type === 'cash') { cashIn += value; continue }
          const ins = s.ticker_symbol ? await ensureInstrument(normSymbol(s.ticker_symbol)).catch(() => null) : null
          if (ins) { rows.push({ symbol: ins.symbol, qty: h.quantity, cost: h.cost_basis ?? value }); continue }
          held += value
          await put('plaid:' + l.id + ':' + a.account_id + ':' + h.security_id, category(a, s), s.ticker_symbol ? s.ticker_symbol + ' · ' + (s.name ?? s.ticker_symbol) : (s.name ?? 'Holding'), h.iso_currency_code ?? 'USD', h.cost_basis ?? null, value,
            { valuation: 'brokerage', source: 'plaid', account: acctName, qty: h.quantity, symbol: s.ticker_symbol ?? null, price: h.institution_price ?? null })
        }
        const acct = (await marketAccounts(mkt))[0]
        if (acct) {
          const now = new Set(rows.map((x) => x.symbol))
          const gone = (await db().query<{ symbol: string }>('SELECT symbol FROM markets.positions WHERE account_id = $1', [mkt])).rows.filter((p) => !now.has(p.symbol)).map((p) => ({ symbol: p.symbol, qty: 0, cost: 0 }))
          await setOpening(acct, [...rows, ...gone], Math.round((cashIn + Math.max(0, (a.balances.current ?? 0) - total)) * 100) / 100)
          await db().query("UPDATE markets.accounts SET cash_as_of = now() WHERE id = $1", [mkt])
        }
        continue
      }
      for (const h of hs) {
        const s = sec.get(h.security_id), cat = category(a, s)
        const value = h.institution_value ?? (h.institution_price ?? 0) * h.quantity
        held += value
        const label = s?.ticker_symbol ? s.ticker_symbol + ' · ' + (s.name ?? s.ticker_symbol) : (s?.name ?? 'Holding')
        await put('plaid:' + l.id + ':' + a.account_id + ':' + h.security_id, cat, label, h.iso_currency_code ?? a.balances.iso_currency_code ?? 'USD', h.cost_basis ?? null, value,
          { valuation: 'brokerage', source: 'plaid', account: acctName, qty: h.quantity, symbol: s?.ticker_symbol ?? null, price: h.institution_price ?? null })
      }
      // Cash not in a position: the account's balance less its positions (never below zero).
      const cash = Math.max(0, (a.balances.current ?? 0) - held)
      if (cash >= 0.01) await put('plaid:' + l.id + ':' + a.account_id + ':$CASH', RETIRE.test(a.subtype ?? '') ? 'retirement' : 'cash', 'Cash · ' + acctName, a.balances.iso_currency_code ?? 'USD', cash, cash, { valuation: 'brokerage', source: 'plaid', account: acctName })
    }
    // Positions no longer at the brokerage: sold (kept for the record).
    await db().query("UPDATE wealth.holdings SET status = 'sold', current_value = 0, updated_at = now() WHERE import_key LIKE $1 AND NOT (import_key = ANY($2)) AND status = 'active'", ['plaid:' + l.id + ':%', seen])
    await db().query("UPDATE wealth.brokerage_links SET status = 'active', error = NULL, last_sync = now(), positions = $2 WHERE id = $1", [l.id, seen.length])
    return seen.length
  } catch (e) {
    await db().query("UPDATE wealth.brokerage_links SET status = 'error', error = $2 WHERE id = $1", [l.id, String((e as Error).message).slice(0, 500)])
    throw e
  }
}
export async function syncBrokerages(): Promise<number> {
  if (!(await db().query("SELECT to_regclass('wealth.brokerage_links') AS t")).rows[0]?.t) return 0
  let n = 0
  for (const { id } of (await db().query<{ id: string }>('SELECT id FROM wealth.brokerage_links ORDER BY created_at')).rows) n += await syncBrokerage(id).catch((e) => { console.error('[brokerage]', id, (e as Error).message); return 0 })
  return n
}
