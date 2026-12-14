// Aidi Business money pages (Money → Overview, Transactions, Payees, Statements) for a company's money account.
// Payees are a name and email over a saved bank or address (wm.crypto_allowlist, or a Nigerian bank in wm.ng_banks);
// sending still goes through the same provider calls as everywhere else (us-money.ts for US companies, the pooled
// stablecoin and naira rails for Nigeria). Payments above the company's limit need a second admin; repeating payments
// create their next one when they go out; scheduled payments are sent by the daily job (paymentsRun).
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import type { Stable } from '~/server/utils/stable'

type Method = 'ach' | 'wire' | 'usdc' | 'usdt' | 'ngn'
const COINS = ['USD', 'USDC', 'USDT']
const today = () => new Date().toISOString().slice(0, 10)
const initials = (s: string) => s.replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '·'

async function clientOf(clientId: string) {
  const c = (await db().query<{ id: string; name: string; country: 'US' | 'NG'; approve_over: string; statements_to: string | null; finvry_org_id: string | null }>('SELECT id, name, country, approve_over, statements_to, finvry_org_id FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  if (!c) throw apiError('not_found', 'Account not found.', 404)
  return c
}

// ---- Payees ----------------------------------------------------------------------------------------------------
// Saved banks and addresses from before payees existed get a payee row (named after their label) the first time.
async function adopt(clientId: string) {
  await db().query(`INSERT INTO wm.payees (client_id, name, method, allow_id, created_by)
    SELECT a.client_id, coalesce(nullif(a.label, ''), a.asset || ' ' || left(a.address, 6) || '…'),
      CASE WHEN a.network IN ('ach', 'bank') THEN 'ach' WHEN a.network = 'wire' THEN 'wire' WHEN a.asset = 'USDT' THEN 'usdt' ELSE 'usdc' END, a.id, a.created_by
    FROM wm.crypto_allowlist a WHERE a.client_id = $1 AND a.removed_at IS NULL AND NOT EXISTS (SELECT 1 FROM wm.payees p WHERE p.allow_id = a.id)`, [clientId])
  await db().query(`INSERT INTO wm.payees (client_id, name, method, ng_bank_id, created_by)
    SELECT n.client_id, n.account_name, 'ngn', n.id, n.created_by FROM wm.ng_banks n
    WHERE n.client_id = $1 AND n.removed_at IS NULL AND NOT EXISTS (SELECT 1 FROM wm.payees p WHERE p.ng_bank_id = n.id)`, [clientId])
}
export async function payeesList(clientId: string) {
  await adopt(clientId)
  const rows = (await db().query<{ id: string; name: string; email: string | null; method: Method; label: string | null; network: string | null; address: string | null; usable_from: string | null; bank_name: string | null; last4: string | null; account_name: string | null; last_at: string | null; last_amount: string | null }>(
    `SELECT p.id, p.name, p.email, p.method, a.label, a.network, a.address, a.usable_from, n.bank_name, n.account_last4 AS last4, n.account_name,
            lp.created_at AS last_at, lp.amount AS last_amount
       FROM wm.payees p
       LEFT JOIN wm.crypto_allowlist a ON a.id = p.allow_id AND a.removed_at IS NULL
       LEFT JOIN wm.ng_banks n ON n.id = p.ng_bank_id AND n.removed_at IS NULL
       LEFT JOIN LATERAL (SELECT created_at, amount FROM wm.payments WHERE payee_id = p.id AND status = 'sent' ORDER BY created_at DESC LIMIT 1) lp ON true
      WHERE p.client_id = $1 AND p.removed_at IS NULL AND (a.id IS NOT NULL OR n.id IS NOT NULL) ORDER BY lower(p.name)`, [clientId])).rows
  return rows.map((r) => {
    const bank = r.method === 'ach' || r.method === 'wire'
    const detail = r.method === 'ngn' ? (r.bank_name ?? '') + ' ··' + r.last4 + ' · ' + r.account_name
      : bank ? (r.label ?? '').replace(/^Bank /, '').replace(/ \(US dollars\)$/, '').replace('••', '··')
        : (r.network ?? '') + ' · ' + (r.address ? r.address.slice(0, 6) + '…' + r.address.slice(-4) : '')
    return { id: r.id, name: r.name, email: r.email, method: r.method, initials: initials(r.name), detail, usable_from: r.usable_from && new Date(r.usable_from) > new Date() ? r.usable_from : null, last_at: r.last_at, last_amount: r.last_amount === null ? null : Number(r.last_amount) }
  })
}
export interface PayeeIn { name: string; email: string; method: Method; bank?: string; routing?: string; account?: string; type?: 'checking' | 'savings'; street?: string; city?: string; state?: string; zip?: string; network?: string; address?: string; bank_code?: string }
export async function payeeAdd(clientId: string, b: PayeeIn, userId: string, hold: number) {
  const c = await clientOf(clientId), r = await railsFor(clientId)
  if (!b.name) throw apiError('invalid', 'Give the payee a name.')
  const allowed: Method[] = c.country === 'US' ? ['ach', 'wire', 'usdc'] : ['ngn', 'usdc', ...(r.usdt ? ['usdt' as const] : []), ...(r.usdOut ? ['ach' as const, 'wire' as const] : [])]
  if (!allowed.includes(b.method)) throw apiError('invalid', 'Choose how to pay them.')
  let allowId: string | null = null, ngBankId: string | null = null, usable: string | null = null
  if (b.method === 'ach' || b.method === 'wire') {
    if (!b.bank || !b.routing || !b.account || !b.street || !b.city || !b.state || !b.zip) throw apiError('invalid', 'Fill in the bank and address details.')
    const bank = { owner: b.name, bank: b.bank, routing: b.routing.replace(/\D/g, ''), account: b.account.replace(/\D/g, ''), type: b.type === 'savings' ? 'savings' as const : 'checking' as const, street: b.street, city: b.city, state: b.state, zip: b.zip }
    const out = c.country === 'NG' ? await usdBankAdd(clientId, bank, b.method, userId, hold) : r.provider === 'bridge' ? await bridgeBankAdd(clientId, bank, userId, hold, b.method) : r.provider === 'bitgo' ? await caasBankAdd(clientId, bank, userId, hold, b.method) : null
    if (!out) throw apiError('off', 'Your account is not ready to pay banks yet.', 400)
    allowId = out.allow_id; usable = out.usable_from
  } else if (b.method === 'ngn') {
    if (!r.bushaRails) throw apiError('off', 'Paying Nigerian banks is not switched on for this account.', 400)
    const out = await ngBankAdd(clientId, String(b.bank_code ?? ''), String(b.account ?? '').replace(/\D/g, ''), userId)
    ngBankId = out.id
  } else {
    const asset = b.method === 'usdt' ? 'USDT' : 'USDC'
    const network = c.country === 'US' ? (await (await usMoney(clientId)).chain(clientId)) ?? '' : String(b.network ?? '')
    const out = await allowAdd(clientId, asset as Stable, network, String(b.address ?? ''), b.name.slice(0, 80), userId, hold)
    allowId = out.allow_id; usable = out.usable_from
  }
  if (!allowId && !ngBankId) throw apiError('invalid', 'That bank or address is already saved.')
  const p = (await db().query<{ id: string }>('INSERT INTO wm.payees (client_id, name, email, method, allow_id, ng_bank_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [clientId, b.name.slice(0, 120), b.email || null, b.method, allowId, ngBankId, userId])).rows[0]!
  return { id: p.id, usable_from: usable }
}
export async function payeeRemove(clientId: string, payeeId: string) {
  const p = (await db().query<{ allow_id: string | null; ng_bank_id: string | null }>('UPDATE wm.payees SET removed_at = now() WHERE id = $1 AND client_id = $2 AND removed_at IS NULL RETURNING allow_id, ng_bank_id', [payeeId, clientId])).rows[0]
  if (!p) throw apiError('not_found', 'Payee not found.', 404)
  if (p.allow_id) await db().query('UPDATE wm.crypto_allowlist SET removed_at = now() WHERE id = $1 AND client_id = $2', [p.allow_id, clientId])
  if (p.ng_bank_id) await db().query('UPDATE wm.ng_banks SET removed_at = now() WHERE id = $1 AND client_id = $2', [p.ng_bank_id, clientId])
  await db().query("UPDATE wm.payments SET status = 'cancelled' WHERE payee_id = $1 AND status IN ('needs_approval', 'scheduled')", [payeeId])
  return { ok: true }
}

// ---- Payments --------------------------------------------------------------------------------------------------
export interface PayIn { payee_id: string; amount: number; send_on?: string; repeat?: string; memo?: string; asset?: string }
export async function paymentCreate(clientId: string, b: PayIn, userId: string) {
  const c = await clientOf(clientId)
  const p = (await db().query<{ id: string; method: Method }>('SELECT id, method FROM wm.payees WHERE id = $1 AND client_id = $2 AND removed_at IS NULL', [b.payee_id, clientId])).rows[0]
  if (!p) throw apiError('invalid', 'Choose who to pay.')
  const amount = Math.round(Number(b.amount) * 100) / 100
  if (!(amount > 0)) throw apiError('invalid', 'Enter an amount.')
  const on = b.send_on && /^\d{4}-\d{2}-\d{2}$/.test(b.send_on) ? b.send_on : today()
  if (on < today()) throw apiError('invalid', 'Pick today or a later date.')
  const repeat = ['weekly', 'biweekly', 'monthly'].includes(String(b.repeat)) ? String(b.repeat) : 'none'
  const asset = p.method === 'ach' || p.method === 'wire' ? 'USD' : p.method === 'usdt' ? 'USDT' : p.method === 'usdc' ? 'USDC' : (b.asset === 'USDT' ? 'USDT' : 'USDC')
  // A second approval is for companies (several admins); an Aidi client's own payments go straight out.
  const over = !!c.finvry_org_id && Number(c.approve_over) > 0 && amount > Number(c.approve_over)
  const status = over ? 'needs_approval' : on > today() ? 'scheduled' : 'sent'
  const row = (await db().query<{ id: string }>(`INSERT INTO wm.payments (client_id, payee_id, amount, asset, memo, send_on, repeat, status, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [clientId, p.id, amount, asset, (b.memo ?? '').slice(0, 140) || null, on, repeat, status === 'sent' ? 'scheduled' : status, userId])).rows[0]!
  await db().query('UPDATE wm.payments SET series_id = id WHERE id = $1', [row.id])
  if (status === 'sent') return { id: row.id, ...(await paymentExecute(row.id)) }
  if (over) wmAlert(clientId, 'asked to send ' + amount.toLocaleString('en-US') + ' ' + asset + ' (needs a second approval)', [['Over', Number(c.approve_over).toLocaleString('en-US')]])
  return { id: row.id, status }
}
const nextDate = (d: string, r: string) => { const x = new Date(d + 'T12:00:00Z'); if (r === 'weekly') x.setUTCDate(x.getUTCDate() + 7); else if (r === 'biweekly') x.setUTCDate(x.getUTCDate() + 14); else x.setUTCMonth(x.getUTCMonth() + 1); return x.toISOString().slice(0, 10) }
// Send it now through the account's provider; a repeating payment then schedules its next one.
export async function paymentExecute(paymentId: string): Promise<{ status: 'sent' | 'failed'; error?: string }> {
  const pay = (await db().query<{ id: string; client_id: string; amount: string; asset: string; memo: string | null; send_on: string; repeat: string; series_id: string | null; created_by: string; approved_by: string | null; payee_id: string; method: Method; allow_id: string | null; ng_bank_id: string | null; name: string }>(
    `SELECT m.id, m.client_id, m.amount, m.asset, m.memo, to_char(m.send_on, 'YYYY-MM-DD') AS send_on, m.repeat, m.series_id, m.created_by, m.approved_by, m.payee_id, p.method, p.allow_id, p.ng_bank_id, p.name
       FROM wm.payments m JOIN wm.payees p ON p.id = m.payee_id WHERE m.id = $1 AND m.status = 'scheduled' FOR UPDATE OF m SKIP LOCKED`, [paymentId])).rows[0]
  if (!pay) return { status: 'failed', error: 'This payment is not waiting to be sent.' }
  const r = await railsFor(pay.client_id), daily = Number((r.cfg as { stable_daily?: number }).stable_daily ?? 0), amount = Number(pay.amount)
  try {
    const out = r.c.country === 'US'
      ? await (await usMoney(pay.client_id)).send(pay.client_id, pay.allow_id!, amount, pay.created_by, daily)
      : pay.method === 'ach' || pay.method === 'wire' ? await usdPayout(pay.client_id, pay.allow_id!, amount, pay.created_by, daily, pay.memo ?? '')
      : pay.method === 'ngn' ? await nairaOutRequest(pay.client_id, pay.asset as Stable, pay.ng_bank_id!, amount, pay.created_by, daily)
        : await stableWithdrawRequest(pay.client_id, pay.asset as Stable, pay.allow_id!, amount, pay.created_by, daily)
    await db().query("UPDATE wm.payments SET status = 'sent', wallet_txn_id = $2, error = NULL WHERE id = $1", [pay.id, out.id])
    await db().query("UPDATE wm.wallet_txns SET detail = detail || jsonb_build_object('payment', $2::text, 'payee', $3::text, 'memo', $4::text) WHERE id = $1", [out.id, pay.id, pay.name, pay.memo ?? ''])
    if (pay.repeat !== 'none') await db().query(`INSERT INTO wm.payments (client_id, payee_id, amount, asset, memo, send_on, repeat, status, series_id, created_by, approved_by, approved_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'scheduled',$8,$9,$10, CASE WHEN $10::uuid IS NULL THEN NULL ELSE now() END)`, [pay.client_id, pay.payee_id, amount, pay.asset, pay.memo, nextDate(pay.send_on, pay.repeat), pay.repeat, pay.series_id ?? pay.id, pay.created_by, pay.approved_by])
    return { status: 'sent' }
  } catch (e) {
    const msg = String((customerSafe(e) as { data?: { error?: { message?: string } } }).data?.error?.message ?? (e as Error).message).slice(0, 300)
    await db().query("UPDATE wm.payments SET status = 'failed', error = $2 WHERE id = $1", [pay.id, msg])
    wmAlert(pay.client_id, 'a payment to ' + pay.name + ' could not be sent', [['Reason', msg]])
    return { status: 'failed', error: msg }
  }
}
export async function paymentDecide(clientId: string, paymentId: string, userId: string, action: 'approve' | 'decline' | 'cancel') {
  const p = (await db().query<{ status: string; created_by: string; send_on: string }>("SELECT status, created_by, to_char(send_on, 'YYYY-MM-DD') AS send_on FROM wm.payments WHERE id = $1 AND client_id = $2", [paymentId, clientId])).rows[0]
  if (!p) throw apiError('not_found', 'Payment not found.', 404)
  if (action === 'cancel') {
    if (!['needs_approval', 'scheduled'].includes(p.status)) throw apiError('invalid', 'Only payments that have not gone out can be cancelled.')
    await db().query("UPDATE wm.payments SET status = 'cancelled', decided_by = $2 WHERE id = $1", [paymentId, userId])
    return { status: 'cancelled' }
  }
  if (p.status !== 'needs_approval') throw apiError('invalid', 'This payment is not waiting for approval.')
  if (p.created_by === userId) throw apiError('forbidden', 'Another admin needs to approve a payment you created.', 403)
  if (action === 'decline') { await db().query("UPDATE wm.payments SET status = 'declined', decided_by = $2 WHERE id = $1", [paymentId, userId]); return { status: 'declined' } }
  await db().query("UPDATE wm.payments SET status = 'scheduled', approved_by = $2, approved_at = now() WHERE id = $1", [paymentId, userId])
  if (p.send_on > today()) return { status: 'scheduled' }
  return paymentExecute(paymentId)
}
// Daily: send scheduled payments that are due (Aidi's workspace context, set by the caller).
export async function paymentsRun() {
  const due = (await db().query<{ id: string }>("SELECT id FROM wm.payments WHERE status = 'scheduled' AND send_on <= current_date ORDER BY send_on, created_at LIMIT 500")).rows
  let sent = 0, failed = 0
  for (const d of due) { const r = await paymentExecute(d.id); if (r.status === 'sent') sent++; else failed++ }
  await usdSettle().catch((e) => console.error('[money] usd settle', (e as Error).message))
  return { sent, failed }
}

// ---- Activity -------------------------------------------------------------------------------------------------
export interface Item { id: string; at: string; dir: 'in' | 'out'; title: string; sub: string; initials: string; status: string; amount: number; currency: string; payment_id: string | null; memo: string | null; by: string | null; approved_by: string | null; waiting_on_you: boolean; error: string | null }
const STATUS_TX: Record<string, string> = { confirmed: 'done', requested: 'processing', pending: 'processing', processing: 'processing', rejected: 'failed' }
export async function moneyActivity(clientId: string, userId: string, f: { filter?: string; q?: string; limit?: number } = {}) {
  const lim = Math.min(Math.max(Number(f.limit ?? 60), 1), 500)
  const tx = (await db().query<{ id: string; created_at: string; kind: string; amount: string; currency: string; status: string; source: string; detail: Record<string, any>; by: string | null; pay_id: string | null; approver: string | null }>(
    `SELECT t.id, t.created_at, t.kind, t.amount, t.currency, t.status, t.source, t.detail, coalesce(pp.full_name, u.email) AS by, m.id AS pay_id, coalesce(ap.full_name, au.email) AS approver
       FROM wm.wallet_txns t
       LEFT JOIN core.users u ON u.id = t.created_by LEFT JOIN core.people pp ON pp.id = u.person_id
       LEFT JOIN wm.payments m ON m.wallet_txn_id = t.id
       LEFT JOIN core.users au ON au.id = m.approved_by LEFT JOIN core.people ap ON ap.id = au.person_id
      WHERE t.client_id = $1 AND t.currency = ANY($2::text[]) ORDER BY t.created_at DESC LIMIT $3`, [clientId, COINS, lim])).rows
  const pend = (await db().query<{ id: string; created_at: string; send_on: string; amount: string; asset: string; status: string; memo: string | null; error: string | null; created_by: string; name: string; method: string; by: string | null }>(
    `SELECT m.id, m.created_at, to_char(m.send_on, 'YYYY-MM-DD') AS send_on, m.amount, m.asset, m.status, m.memo, m.error, m.created_by, p.name, p.method, coalesce(pp.full_name, u.email) AS by
       FROM wm.payments m JOIN wm.payees p ON p.id = m.payee_id LEFT JOIN core.users u ON u.id = m.created_by LEFT JOIN core.people pp ON pp.id = u.person_id
      WHERE m.client_id = $1 AND m.wallet_txn_id IS NULL AND m.status IN ('needs_approval', 'scheduled', 'failed', 'declined') ORDER BY m.created_at DESC LIMIT 100`, [clientId])).rows
  const METHOD: Record<string, string> = { ach: 'ACH', wire: 'Wire', usdc: 'USDC', usdt: 'USDT', ngn: 'Nigerian bank' }
  const items: Item[] = [
    ...pend.map((p) => ({ id: 'p:' + p.id, at: p.status === 'scheduled' ? p.send_on + 'T12:00:00Z' : p.created_at, dir: 'out' as const, title: p.name, sub: METHOD[p.method] + (p.memo ? ' · ' + p.memo : ''), initials: initials(p.name), status: p.status, amount: Number(p.amount), currency: p.asset, payment_id: p.id, memo: p.memo, by: p.by, approved_by: null, waiting_on_you: p.status === 'needs_approval' && p.created_by !== userId, error: p.error })),
    ...tx.map((t) => {
      const d = t.detail ?? {}, out = t.kind === 'withdrawal' || t.kind === 'fee' || (t.kind === 'adjustment' && Number(t.amount) < 0)
      const title = d.payee ? String(d.payee) : t.kind === 'fee' ? 'Aidi fee' : t.kind === 'deposit' ? (d.type === 'direct_deposit' || d.type === 'deposit' ? 'Money in' : d.from ? String(d.from) : 'Money in') : d.cashout?.name ? String(d.cashout.name) : d.to?.label ? String(d.to.label) : t.kind === 'adjustment' ? 'Adjustment' : 'Money out'
      const sub = t.kind === 'deposit' ? (t.currency === 'USD' ? 'Bank transfer in' : t.currency + ' received') : t.kind === 'fee' ? String(d.label ?? 'Fee') : d.cashout ? 'To ' + d.cashout.bank + ' ··' + d.cashout.last4 : d.to?.network ? (['ach', 'bank'].includes(d.to.network) ? 'ACH' : d.to.network === 'wire' ? 'Wire' : t.currency + ' · ' + d.to.network) : t.currency
      const st = STATUS_TX[t.status] ?? t.status
      return { id: 't:' + t.id, at: t.created_at, dir: out ? 'out' as const : 'in' as const, title, sub: sub + (d.memo ? ' · ' + d.memo : ''), initials: initials(title), status: st === 'done' ? (out ? 'paid' : 'received') : st, amount: Math.abs(Number(t.amount)), currency: t.currency, payment_id: t.pay_id, memo: d.memo || null, by: t.by, approved_by: t.approver, waiting_on_you: false, error: d.error ? String(d.error) : null }
    })
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)))
  const q = (f.q ?? '').trim().toLowerCase()
  const keep = items.filter((i) => (f.filter === 'in' ? i.dir === 'in' : f.filter === 'out' ? i.dir === 'out' : f.filter === 'waiting' ? ['needs_approval', 'scheduled', 'processing'].includes(i.status) : f.filter === 'coins' ? i.currency !== 'USD' : true)
    && (!q || (i.title + ' ' + i.sub + ' ' + i.amount).toLowerCase().includes(q)))
  return keep.slice(0, lim)
}
// Balances over time, month totals and top payees, from the ledger and the current balance.
export async function moneySummary(clientId: string, balance: number) {
  const rows = (await db().query<{ d: string; net: string; inn: string; out: string }>(
    `SELECT to_char(created_at::date, 'YYYY-MM-DD') AS d,
            sum(CASE WHEN kind IN ('withdrawal','fee') THEN -amount ELSE amount END)::text AS net,
            sum(CASE WHEN kind IN ('withdrawal','fee') THEN 0 ELSE amount END)::text AS inn,
            sum(CASE WHEN kind IN ('withdrawal','fee') THEN amount ELSE 0 END)::text AS out
       FROM wm.wallet_txns WHERE client_id = $1 AND status = 'confirmed' AND currency = ANY($2::text[]) AND created_at > now() - interval '100 days' GROUP BY 1 ORDER BY 1 DESC`, [clientId, COINS])).rows
  const byDay = new Map(rows.map((r) => [r.d, Number(r.net)]))
  const series: { d: string; v: number }[] = []
  let v = balance
  for (let i = 0; i < 90; i++) {
    const day = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10)
    series.push({ d: day, v: Math.round(v * 100) / 100 })
    v -= byDay.get(day) ?? 0
  }
  const month = today().slice(0, 7)
  const thisM = rows.filter((r) => r.d.startsWith(month))
  const weeks: { w: string; in: number; out: number }[] = []
  for (let i = 11; i >= 0; i--) {
    const end = new Date(Date.now() - i * 7 * 86400_000), start = new Date(end.getTime() - 7 * 86400_000)
    const inW = rows.filter((r) => r.d > start.toISOString().slice(0, 10) && r.d <= end.toISOString().slice(0, 10))
    weeks.push({ w: end.toISOString().slice(0, 10), in: inW.reduce((s, r) => s + Number(r.inn), 0), out: inW.reduce((s, r) => s + Number(r.out), 0) })
  }
  const top = (await db().query<{ name: string; total: string }>(`SELECT p.name, sum(m.amount)::text AS total FROM wm.payments m JOIN wm.payees p ON p.id = m.payee_id
     WHERE m.client_id = $1 AND m.status = 'sent' AND m.created_at >= date_trunc('month', now()) GROUP BY p.name ORDER BY sum(m.amount) DESC LIMIT 4`, [clientId])).rows
  return { series: series.reverse(), month_in: thisM.reduce((s, r) => s + Number(r.inn), 0), month_out: thisM.reduce((s, r) => s + Number(r.out), 0), weeks, top: top.map((t) => ({ name: t.name, total: Number(t.total) })) }
}

// ---- Statements -----------------------------------------------------------------------------------------------
export async function statementMonths(clientId: string, balance: number, year: number) {
  const rows = (await db().query<{ m: string; inn: string; out: string }>(
    `SELECT to_char(created_at, 'YYYY-MM') AS m, sum(CASE WHEN kind IN ('withdrawal','fee') THEN 0 ELSE amount END)::text AS inn, sum(CASE WHEN kind IN ('withdrawal','fee') THEN amount ELSE 0 END)::text AS out
       FROM wm.wallet_txns WHERE client_id = $1 AND status = 'confirmed' AND currency = ANY($2::text[]) GROUP BY 1 ORDER BY 1 DESC`, [clientId, COINS])).rows
  const first = (await db().query<{ m: string | null }>("SELECT to_char(min(created_at), 'YYYY-MM') AS m FROM wm.wallet_txns WHERE client_id = $1", [clientId])).rows[0]?.m
  const nowM = today().slice(0, 7), out: { month: string; open: number; in: number; out: number; close: number; current: boolean }[] = []
  let close = balance
  const months: string[] = []
  for (let d = new Date(nowM + '-01T12:00:00Z'); ; d.setUTCMonth(d.getUTCMonth() - 1)) {
    const m = d.toISOString().slice(0, 7); months.push(m)
    if (!first || m <= first || months.length > 120) break
  }
  for (const m of months) {
    const r = rows.find((x) => x.m === m), i = Number(r?.inn ?? 0), o = Number(r?.out ?? 0)
    const open = close - i + o
    if (m.startsWith(String(year))) out.push({ month: m, open: Math.round(open * 100) / 100, in: i, out: o, close: Math.round(close * 100) / 100, current: m === nowM })
    close = open
  }
  const years = [...new Set(months.map((m) => Number(m.slice(0, 4))))]
  return { months: out, years }
}
// Rows for an export, oldest first.
export async function moneyRows(clientId: string, from: string, to: string) {
  return (await db().query<{ at: string; kind: string; amount: string; currency: string; status: string; reference: string | null; detail: Record<string, any> }>(
    `SELECT to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, kind, amount, currency, status, reference, detail FROM wm.wallet_txns
      WHERE client_id = $1 AND currency = ANY($2::text[]) AND created_at >= $3::date AND created_at < $4::date + 1 ORDER BY created_at`, [clientId, COINS, from, to])).rows
    .map((t) => {
      const out = t.kind === 'withdrawal' || t.kind === 'fee', d = t.detail ?? {}
      const desc = d.payee ? String(d.payee) : t.kind === 'fee' ? 'Aidi fee' + (d.label ? ': ' + d.label : '') : t.kind === 'deposit' ? 'Money in' : d.cashout?.name ? String(d.cashout.name) : d.to?.label ? String(d.to.label) : t.kind
      return { date: t.at.slice(0, 10), at: t.at, description: desc, memo: String(d.memo ?? ''), status: t.status === 'confirmed' ? 'Completed' : t.status === 'rejected' ? 'Failed' : 'Processing', amount: (out ? -1 : 1) * Number(t.amount), currency: t.currency, reference: t.reference ?? '' }
    })
}
export function moneyCsv(rows: Awaited<ReturnType<typeof moneyRows>>) {
  const q = (s: string) => '"' + s.replace(/"/g, '""') + '"'
  return '\ufeffDate,Description,Memo,Status,Amount,Currency,Reference\n' + rows.map((r) => [r.date, q(r.description), q(r.memo), r.status, r.amount.toFixed(2), r.currency, q(r.reference)].join(',')).join('\n') + '\n'
}
// QuickBooks bank import (Web Connect, .qbo).
export function moneyQbo(rows: Awaited<ReturnType<typeof moneyRows>>, from: string, to: string, acct: string) {
  const d = (s: string) => s.replace(/-/g, '').slice(0, 8), A = (x: string) => W(x).replace(/[^\x20-\x7e]/g, '').replace(/[<>&]/g, ' ')
  const done = rows.filter((r) => r.status === 'Completed'), bal = done.reduce((s, r) => s + r.amount, 0)
  const tx = done.map((r, i) => `<STMTTRN><TRNTYPE>${r.amount < 0 ? 'DEBIT' : 'CREDIT'}<DTPOSTED>${d(r.date)}120000<TRNAMT>${r.amount.toFixed(2)}<FITID>${(r.reference || r.at + '-' + i).replace(/[^A-Za-z0-9-]/g, '').slice(0, 32)}<NAME>${A(r.description).slice(0, 32)}<MEMO>${A(r.memo || r.currency).slice(0, 64)}</STMTTRN>`).join('\n')
  return `OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\nSECURITY:NONE\nENCODING:USASCII\nCHARSET:1252\nCOMPRESSION:NONE\nOLDFILEUID:NONE\nNEWFILEUID:NONE\n\n<OFX><SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>${d(today())}120000<LANGUAGE>ENG<INTU.BID>3000</SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><TRNUID>1<STATUS><CODE>0<SEVERITY>INFO</STATUS><STMTRS><CURDEF>USD<BANKACCTFROM><BANKID>000000000<ACCTID>${acct.replace(/\D/g, '').slice(-12) || '0000'}<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>${d(from)}<DTEND>${d(to)}\n${tx}\n</BANKTRANLIST><LEDGERBAL><BALAMT>${bal.toFixed(2)}<DTASOF>${d(to)}</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>\n`
}
// A statement (or any date range) as a PDF, and the account letter.
async function pdfBase(title: string) {
  const pdf = await PDFDocument.create(), reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold), it = await pdf.embedFont(StandardFonts.TimesRomanItalic)
  const lg = LOGO_PNG.aidi, logo = await pdf.embedPng(Buffer.from(lg.b64, 'base64'))
  const navy = rgb(0.05, 0.1, 0.18), soft = rgb(0.42, 0.45, 0.5), rule = rgb(0.88, 0.88, 0.86)
  const page = () => {
    const pg = pdf.addPage([612, 792]), lh = 20, lw = lh * lg.w / lg.h
    pg.drawImage(logo, { x: 48, y: 744, width: lw, height: lh })
    pg.drawLine({ start: { x: 48 + lw + 9, y: 742 }, end: { x: 48 + lw + 9, y: 766 }, thickness: 0.6, color: rule })
    pg.drawText('Business', { x: 48 + lw + 18, y: 749, size: 14, font: it, color: navy })
    pg.drawText(W(title), { x: 564 - bold.widthOfTextAtSize(W(title), 11), y: 750, size: 11, font: bold, color: navy })
    return pg
  }
  return { pdf, reg, bold, navy, soft, rule, page }
}
// PDF text: the standard fonts only cover Western characters, so accents are simplified and anything else dropped.
const W = (x: string) => x.replace(/\u2212/g, '-').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e\xa0-\xff\u2022\u2026\u2013\u2014\u2018\u2019\u201c\u201d]/g, '')
const usd = (v: number, c = 'USD') => (v < 0 ? '-' : '') + (c === 'USD' || c === 'USDC' || c === 'USDT' ? '$' : '') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (c === 'USD' ? '' : ' ' + c)
export async function moneyStatementPdf(clientId: string, from: string, to: string, balance: number) {
  const c = await clientOf(clientId), rows = await moneyRows(clientId, from, to)
  const after = (await db().query<{ net: string }>(`SELECT coalesce(sum(CASE WHEN kind IN ('withdrawal','fee') THEN -amount ELSE amount END), 0)::text AS net FROM wm.wallet_txns
      WHERE client_id = $1 AND status = 'confirmed' AND currency = ANY($2::text[]) AND created_at >= $3::date + 1`, [clientId, COINS, to])).rows[0]
  const close = balance - Number(after?.net ?? 0), done = rows.filter((r) => r.status === 'Completed')
  const inn = done.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0), out = -done.filter((r) => r.amount < 0).reduce((s, r) => s + r.amount, 0), open = close - inn + out
  const ent = c.country === 'US' ? 'Aidi Wealth LLC' : 'Aidi Technology Limited'
  const { pdf, reg, bold, navy, soft, rule, page } = await pdfBase('Account statement')
  let pg = page(), y = 700
  const t = (s: string, x: number, size = 9.5, f = reg, col = navy) => pg.drawText(W(s), { x, y, size, font: f, color: col })
  t(c.name, 48, 15, bold); y -= 18; t(fmtD(from) + ' to ' + fmtD(to), 48, 10, reg, soft); y -= 34
  const box = [['Opening balance', open], ['Money in', inn], ['Money out', -out], ['Closing balance', close]] as const
  box.forEach(([l, v], i) => { const x = 48 + i * 129; pg.drawText(l, { x, y: y + 14, size: 8.5, font: reg, color: soft }); pg.drawText(usd(v as number), { x, y: y - 2, size: 13, font: bold, color: navy }) })
  y -= 34
  const head = () => { pg.drawLine({ start: { x: 48, y: y + 12 }, end: { x: 564, y: y + 12 }, thickness: 0.6, color: rule }); ['Date', 'Description', 'Status', 'Amount'].forEach((h, i) => pg.drawText(h, { x: [48, 120, 380, 470][i]!, y, size: 8.5, font: bold, color: soft })); y -= 16 }
  head()
  for (const r of rows) {
    if (y < 70) { pg = page(); y = 710; head() }
    t(fmtD(r.date), 48, 9); t((r.description + (r.memo ? ' · ' + r.memo : '')).slice(0, 52), 120, 9); t(r.status, 380, 9, reg, soft)
    const a = W(usd(r.amount, r.currency)); pg.drawText(a, { x: 564 - reg.widthOfTextAtSize(a, 9), y, size: 9, font: reg, color: navy }); y -= 15
  }
  if (!rows.length) { t('No transactions in this period.', 48, 9.5, reg, soft); y -= 15 }
  const foot = 'Aidi Business is provided by ' + ent + '. Funds are held by a licensed partner in ' + c.name + '\'s name' + (c.country === 'NG' ? ' (stablecoins with a qualified custodian)' : '') + '; not a bank account and not FDIC insured.'
  for (const p of pdf.getPages()) p.drawText(W(foot).slice(0, 150), { x: 48, y: 36, size: 7, font: reg, color: soft })
  return pdf.save()
}
const fmtD = (s: string) => new Date(s.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
export async function moneyLetterPdf(clientId: string, details: { label: string; value: string }[]) {
  const c = await clientOf(clientId), ent = c.country === 'US' ? 'Aidi Wealth LLC' : 'Aidi Technology Limited'
  const { pdf, reg, bold, navy, soft, page } = await pdfBase('Account letter')
  const pg = page(); let y = 690
  const t = (s: string, x: number, size = 10.5, f = reg, col = navy) => { pg.drawText(W(s), { x, y, size, font: f, color: col }); y -= size + 7 }
  t(fmtD(today()), 48, 10, reg, soft); y -= 10
  t('To whom it may concern', 48, 11, bold); y -= 6
  const body = `This letter confirms that ${c.name} holds an Aidi Business money account, provided by ${ent}, in its own name. The account details are:`
  for (const line of wrap(W(body), reg, 10.5, 516)) t(line, 48)
  y -= 6
  for (const d of details) { pg.drawText(W(d.label), { x: 60, y, size: 10.5, font: reg, color: soft }); pg.drawText(W(d.value), { x: 220, y, size: 10.5, font: bold, color: navy }); y -= 18 }
  y -= 8
  for (const line of wrap('Funds are held by a licensed partner in the company\'s name. This is not a bank account and is not FDIC insured. This letter does not state a balance.', reg, 10, 516)) t(line, 48, 10, reg, soft)
  y -= 16; t(ent, 48, 11, bold); t('joinaidi.com', 48, 10, reg, soft)
  return pdf.save()
}
function wrap(s: string, f: { widthOfTextAtSize: (t: string, n: number) => number }, size: number, w: number) {
  const out: string[] = []; let line = ''
  for (const word of s.split(' ')) { const t = line ? line + ' ' + word : word; if (f.widthOfTextAtSize(t, size) > w) { out.push(line); line = word } else line = t }
  if (line) out.push(line)
  return out
}
// Monthly: last month's statement to the company's accountant, if they set an email (the 2nd of the month).
export async function statementsRun() {
  if (new Date().getUTCDate() !== 2) return { sent: 0 }
  const list = (await db().query<{ id: string; name: string; statements_to: string }>("SELECT id, name, statements_to FROM wm.clients WHERE statements_to IS NOT NULL AND finvry_org_id IS NOT NULL AND status = 'active'")).rows
  const d = new Date(); d.setUTCDate(0); const to = d.toISOString().slice(0, 10), from = to.slice(0, 8) + '01'
  let sent = 0
  for (const c of list) {
    try {
      const bal = await moneyBalance(c.id)
      const pdf = await moneyStatementPdf(c.id, from, to, bal)
      const label = new Date(from + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
      await sendEmail({ to: c.statements_to, subject: c.name + ': Aidi Business statement, ' + label, text: 'Attached is the ' + label + ' statement for ' + c.name + '\'s Aidi Business money account.', html: '<p>Attached is the ' + label + ' statement for ' + c.name + '\'s Aidi Business money account.</p>', brand: 'finvry', attachments: [{ filename: 'Aidi Business statement ' + from.slice(0, 7) + '.pdf', content: pdf }] })
      sent++
    } catch (e) { console.log('[money] statement email', c.id, (e as Error).message) }
  }
  return { sent }
}
// The account's balance in dollars (US dollars and stablecoins).
export async function moneyBalance(clientId: string): Promise<number> {
  const v = await stableView(clientId).catch(() => ({ balances: {} as Record<string, number> }))
  return Object.entries(v.balances ?? {}).filter(([k]) => COINS.includes(k)).reduce((s, [, n]) => s + Number(n ?? 0), 0)
}
