// Live bank transactions kept up to date incrementally: each connection keeps a cursor, and /transactions/sync returns
// what was added, changed or removed since. Run when the bank sends a notice (webhook), when "Refresh bank feed" is
// pressed, and every six hours as a fallback. Pending transactions wait until they post. Cards come in (purchases are
// spend; paying the card bill is a transfer); loans do not.
import { createHash, createPublicKey, verify } from 'node:crypto'
import { isCard, isDebt, CARD_PAY } from '~/shared/bank'
interface STxn { transaction_id: string; account_id: string; amount: number; date: string; pending: boolean; name: string; merchant_name?: string | null; iso_currency_code: string | null; unofficial_currency_code: string | null; personal_finance_category?: { primary?: string } | null }
interface SyncPage { added: STxn[]; modified: STxn[]; removed: { transaction_id: string }[]; next_cursor: string; has_more: boolean }
export interface PItem { id: string; access_token_enc: string; institution: string | null; entity_id: string | null; tx_cursor: string | null }
const ITEM_COLS = 'id, access_token_enc, institution, entity_id, tx_cursor'

// The account name the feed's transactions are kept under.
export const feedLabel = (inst: string | null, a: { name: string; mask: string | null }) => (inst ?? 'Bank') + ' · ' + a.name + (a.mask ? ' ··' + a.mask : '')

// Clear a connection's transactions and bring them all back from the bank (the full history Plaid has, as when it was
// first linked). Categories the founder set by hand are put back on the same transactions; "always" rules apply anyway.
export async function resyncPlaidItem(id: string): Promise<{ removed: number; added: number }> {
  await ensureRepaired(id)
  const it = (await db().query<PItem>(`SELECT ${ITEM_COLS} FROM banking.plaid_items WHERE id = $1`, [id])).rows[0]
  if (!it) return { removed: 0, added: 0 }
  const ids = await liveAccountIds(it.id)
  const kept = ids.length ? (await db().query<{ source_ref: string; category: string }>("SELECT source_ref, category FROM banking.ledger WHERE source = 'bank_feed' AND plaid_account_id = ANY($1::uuid[]) AND category_by = 'manual' AND category IS NOT NULL", [ids])).rows : []
  const removed = await clearFeed(it)
  await db().query('UPDATE banking.plaid_items SET tx_cursor = NULL, needs_sync = true WHERE id = $1', [id])
  const r = await syncPlaidItem({ ...it, tx_cursor: null })
  for (const k of kept) await db().query("UPDATE banking.ledger SET category = $2, category_by = 'manual' WHERE source = 'bank_feed' AND source_ref = $1 AND plaid_account_id = ANY($3::uuid[])", [k.source_ref, k.category, ids])
  return { removed, added: r.added }
}

// ── Exact repair by the bank's own transaction ids (203_feed_repair.sql) ──
// Earlier clean-ups matched copies by label, day and amount, which can keep a duplicate or delete a real payment, and
// left payments with no account id where a label was shared. Each connection is read again once from the start of its
// history. Every payment the bank lists for one of the connection's live accounts is tied to that account and moved
// to its company (and brought back if a clean-up removed it); every payment it lists for an account that is skipped
// (a duplicate of one connected elsewhere) or taken out is deleted, by its own transaction id. Nothing is matched by
// name, day or amount. Run before anything that moves or deletes a connection's payments by account id.
// It always runs with every account of its own workspace in view (row-level security off, every query limited to the
// connection's workspace): run inside a request by someone limited to some companies, or who cannot see a hidden one,
// accounts they cannot see would otherwise look missing and their payments be deleted.
export async function repairPlaidItem(it: PItem): Promise<{ tied: number; deleted: number; restored: number }> {
  return asPlatform(() => repairAll(it))
}
async function repairAll(it: PItem): Promise<{ tied: number; deleted: number; restored: number }> {
  const org = (await db().query<{ organization_id: string }>('SELECT organization_id FROM banking.plaid_items WHERE id = $1', [it.id])).rows[0]?.organization_id
  if (!org) return { tied: 0, deleted: 0, restored: 0 }
  const live = (await db().query<{ id: string; account_id: string; name: string; mask: string | null; type: string | null; subtype: string | null; entity_id: string | null }>('SELECT id, account_id, name, mask, type, subtype, entity_id FROM banking.plaid_accounts WHERE item_id = $1 AND organization_id = $2', [it.id, org])).rows
  const byPlaid = new Map(live.map((a) => [a.account_id, a]))
  const token = decryptText(it.access_token_enc)
  const all: STxn[] = []
  let cursor: string | undefined, more = true
  for (let n = 0; n < 200 && more; n++) {
    const j = await plaid<SyncPage>('/transactions/sync', { access_token: token, cursor, count: 500, options: { include_personal_finance_category: true } })
    all.push(...j.added); cursor = j.next_cursor; more = j.has_more
  }
  const main = it.entity_id ?? (await db().query<{ id: string }>("SELECT id FROM core.entities WHERE organization_id = $1 AND kind = 'operating' AND parent_id IS NULL ORDER BY created_at LIMIT 1", [org])).rows[0]?.id ?? null
  const tieRefs: string[] = [], tieAcct: string[] = [], tieEnt: (string | null)[] = [], dropRefs: string[] = []
  for (const t of all) {
    if (t.pending) continue
    const a = byPlaid.get(t.account_id)
    if (a) { tieRefs.push(t.transaction_id); tieAcct.push(a.id); tieEnt.push(a.entity_id ?? main) } else dropRefs.push(t.transaction_id)
  }
  const tied = tieRefs.length ? (await db().query(`UPDATE banking.ledger l SET plaid_account_id = x.acct, entity_id = coalesce(x.ent, l.entity_id)
      FROM unnest($1::text[], $2::uuid[], $3::uuid[]) AS x(ref, acct, ent)
     WHERE l.organization_id = $4 AND l.source = 'bank_feed' AND l.source_ref = x.ref AND (l.plaid_account_id IS DISTINCT FROM x.acct OR l.entity_id IS DISTINCT FROM coalesce(x.ent, l.entity_id))`, [tieRefs, tieAcct, tieEnt, org])).rowCount ?? 0 : 0
  const deleted = dropRefs.length ? (await db().query("DELETE FROM banking.ledger WHERE organization_id = $2 AND source = 'bank_feed' AND source_ref = ANY($1::text[])", [dropRefs, org])).rowCount ?? 0 : 0
  // A payment of a live account that is missing (removed by an earlier clean-up) comes back; ones present are kept.
  const r = await syncPlaidItem({ ...it, tx_cursor: null })
  await db().query('UPDATE banking.plaid_items SET needs_repair = false WHERE id = $1', [it.id])
  console.log('[plaid repair]', it.id, { tied, deleted, restored: r.added })
  return { tied, deleted, restored: r.added }
}
// Repair a connection first if it has not been yet (see repairPlaidItem).
export async function ensureRepaired(itemId: string): Promise<void> {
  const it = (await db().query<PItem & { needs_repair: boolean }>(`SELECT ${ITEM_COLS}, needs_repair FROM banking.plaid_items WHERE id = $1 AND wm_client_id IS NULL`, [itemId])).rows[0]
  if (it?.needs_repair && plaidOn()) await repairPlaidItem(it)
}

// The live accounts on this connection. Payments and balances are deleted by these ids, never by the account name.
async function liveAccountIds(itemId: string): Promise<string[]> {
  return (await db().query<{ id: string }>('SELECT id FROM banking.plaid_accounts WHERE item_id = $1', [itemId])).rows.map((a) => a.id)
}
// Remove a connection's payments from Banking, and with balances its saved daily balances too (the connection stays).
// Only the accounts on this connection. Another account at the same bank, or one whose name starts with the bank, stays.
export async function clearFeed(it: PItem, balances = false): Promise<number> {
  await ensureRepaired(it.id)
  const ids = await liveAccountIds(it.id)
  if (!ids.length) return 0
  const n = (await db().query("DELETE FROM banking.ledger WHERE source = 'bank_feed' AND plaid_account_id = ANY($1::uuid[])", [ids])).rowCount ?? 0
  if (balances) await db().query("DELETE FROM banking.balances WHERE source = 'bank_feed' AND plaid_account_id = ANY($1::uuid[])", [ids])
  return n
}
export async function plaidItem(id: string): Promise<PItem | undefined> { return (await db().query<PItem>(`SELECT ${ITEM_COLS} FROM banking.plaid_items WHERE id = $1 AND wm_client_id IS NULL`, [id])).rows[0] }

// A bank connected again to bring in two years of history (history length is fixed when a bank is first connected):
// the new connection's payments replace the old one's. Only the old connection's own accounts are cleared, by their
// id. Categories set by hand are put back on the new connection's accounts (same account, day, amount and direction).
export async function replacePlaidItem(oldId: string, newId: string): Promise<{ replaced: boolean; removed: number; added: number }> {
  const [o, n] = await Promise.all([oldId, newId].map(async (id) => (await db().query<PItem>(`SELECT ${ITEM_COLS} FROM banking.plaid_items WHERE id = $1`, [id])).rows[0]))
  if (!o || !n) return { replaced: false, removed: 0, added: 0 }
  if ((o.institution ?? '').toLowerCase() !== (n.institution ?? '').toLowerCase()) { await syncPlaidItem(n); return { replaced: false, removed: 0, added: 0 } }
  await ensureRepaired(oldId)
  const oldIds = await liveAccountIds(oldId)
  const kept = oldIds.length ? (await db().query<{ account_label: string; d: string; amount: string; direction: string; category: string }>("SELECT account_label, txn_date::text AS d, amount::text, direction, category FROM banking.ledger WHERE source = 'bank_feed' AND plaid_account_id = ANY($1::uuid[]) AND category_by = 'manual' AND category IS NOT NULL", [oldIds])).rows : []
  const removed = oldIds.length ? (await db().query("DELETE FROM banking.ledger WHERE source = 'bank_feed' AND plaid_account_id = ANY($1::uuid[])", [oldIds])).rowCount ?? 0 : 0
  await plaid('/item/remove', { access_token: decryptText(o.access_token_enc) }).catch(() => {})
  await db().query('DELETE FROM banking.plaid_items WHERE id = $1', [oldId])
  const r = await syncPlaidItem(n)
  const newIds = await liveAccountIds(newId)
  for (const k of kept) if (newIds.length) await db().query("UPDATE banking.ledger SET category = $5, category_by = 'manual' WHERE source = 'bank_feed' AND plaid_account_id = ANY($6::uuid[]) AND account_label = $1 AND txn_date = $2 AND amount = $3 AND direction = $4", [k.account_label, k.d, k.amount, k.direction, k.category, newIds])
  return { replaced: true, removed, added: r.added }
}

export async function syncPlaidItem(it: PItem): Promise<{ added: number; modified: number; removed: number }> {
  // Accounts skipped (duplicates of ones already connected, or taken out) are not here, so their payments are left out.
  const accts = new Map((await db().query<{ id: string; account_id: string; name: string; mask: string | null; type: string | null; subtype: string | null; entity_id: string | null }>('SELECT id, account_id, name, mask, type, subtype, entity_id FROM banking.plaid_accounts WHERE item_id = $1', [it.id])).rows.map((a) => [a.account_id, a]))
  const cardKeys = await cardIssuerKeys(), token = decryptText(it.access_token_enc)
  const pages = async (start: string | null) => {
    const out: SyncPage = { added: [], modified: [], removed: [], next_cursor: start ?? '', has_more: true }
    let cursor = start ?? undefined
    for (let n = 0; n < 60 && out.has_more; n++) {
      const j = await plaid<SyncPage>('/transactions/sync', { access_token: token, cursor, count: 500, options: { include_personal_finance_category: true } })
      out.added.push(...j.added); out.modified.push(...j.modified); out.removed.push(...j.removed); out.next_cursor = j.next_cursor; out.has_more = j.has_more; cursor = j.next_cursor
    }
    return out
  }
  // Changes during paging mean starting again from the same cursor (Plaid's rule).
  let p: SyncPage
  try { p = await pages(it.tx_cursor) } catch (e) { if (!/MUTATION_DURING_PAGINATION/.test(String((e as Error).message))) throw e; p = await pages(it.tx_cursor) }
  const toRail = (t: STxn): RailTxn | null => {
    const a = accts.get(t.account_id)
    if (t.pending || !a || (isDebt(a) && !isCard(a))) return null
    const card = isCard(a), cardPay = card ? t.amount < 0 && CARD_PAY.test(t.name) : t.amount > 0 && cardKeys.some((k) => vendorKey(t.name, t.merchant_name).key.startsWith(k)) && (CARD_PAY.test(t.name) || ['LOAN_PAYMENTS', 'TRANSFER_OUT'].includes(t.personal_finance_category?.primary ?? ''))
    // The bank reports money out as a positive amount.
    return { entity: a.entity_id ?? it.entity_id, plaid: a.id, ref: t.transaction_id, date: t.date, description: t.name, vendor: t.merchant_name ?? null, amount: -t.amount, currency: t.iso_currency_code || t.unofficial_currency_code || 'USD', account: feedLabel(it.institution, a), bank_category: t.personal_finance_category?.primary ?? null, category: cardPay ? 'transfer' : card && t.amount < 0 ? 'other_income' : undefined }
  }
  const added = await addToLedger('bank_feed', p.added.map(toRail).filter((x): x is RailTxn => !!x), it.entity_id ?? await bankHomeEntityId())
  let modified = 0
  for (const t of p.modified) {
    const r = toRail(t); if (!r) continue
    const dir = r.amount < 0 ? 'out' : 'in', amt = Math.abs(r.amount)
    // Amounts in the company's currency and dollars keep their ratio to the new amount.
    const u = await db().query("UPDATE banking.ledger SET txn_date = $2, description = $3, direction = $4, amount_base = CASE WHEN amount = 0 THEN amount_base ELSE round(amount_base * $5 / amount, 2) END, amount_usd = CASE WHEN amount = 0 OR amount_usd IS NULL THEN amount_usd ELSE round(amount_usd * $5 / amount, 2) END, amount = $5 WHERE source = 'bank_feed' AND source_ref = $1", [r.ref, r.date, r.description.slice(0, 500), dir, amt])
    if (!u.rowCount) modified += await addToLedger('bank_feed', [r], it.entity_id ?? await bankHomeEntityId()); else modified++
  }
  const gone = p.removed.map((x) => x.transaction_id)
  const removed = gone.length ? (await db().query("DELETE FROM banking.ledger WHERE source = 'bank_feed' AND source_ref = ANY($1::text[])", [gone])).rowCount ?? 0 : 0
  await db().query('UPDATE banking.plaid_items SET tx_cursor = $2, synced_at = now(), needs_sync = false WHERE id = $1', [it.id, p.next_cursor])
  // Aidi OS: the monthly statement view other pages read follows the feed.
  await syncFeedStatements(it.id).catch((e) => console.error('[feed statements]', it.id, (e as Error).message))
  return { added, modified, removed }
}

// Every live connection in this workspace that is due: the bank sent a notice, it was never synced, it is over six
// hours old, or a refresh was asked for.
export async function syncPlaidItems(force = false): Promise<number> {
  if (!plaidOn()) return 0
  const items = (await db().query<PItem & { needs_repair: boolean }>(`SELECT ${ITEM_COLS}, needs_repair FROM banking.plaid_items WHERE wm_client_id IS NULL AND error IS NULL AND ($1 OR needs_sync OR needs_repair OR synced_at IS NULL OR synced_at < now() - interval '6 hours') ORDER BY needs_repair DESC, synced_at NULLS FIRST`, [force])).rows
  let n = 0
  for (const it of items) { try { n += it.needs_repair ? (await repairPlaidItem(it)).restored : (await syncPlaidItem(it)).added } catch (e) { const m = String((e as Error).message); await db().query('UPDATE banking.plaid_items SET error = $2 WHERE id = $1', [it.id, m.slice(0, 300)]); console.error('[plaid sync]', it.id, m) } }
  return n
}

// Point a connection's notices at this site (new connections get it when they are made).
export async function ensureWebhook(webhook: string) {
  if (!plaidOn()) return 0
  const items = (await db().query<{ id: string; access_token_enc: string }>('SELECT id, access_token_enc FROM banking.plaid_items WHERE wm_client_id IS NULL AND webhook_url IS DISTINCT FROM $1', [webhook])).rows
  for (const it of items) { try { await plaid('/item/webhook/update', { access_token: decryptText(it.access_token_enc), webhook }); await db().query('UPDATE banking.plaid_items SET webhook_url = $2 WHERE id = $1', [it.id, webhook]) } catch (e) { console.error('[plaid webhook]', it.id, (e as Error).message) } }
  return items.length
}

// A Plaid notice is genuine when its JWT (ES256, signed with a key Plaid serves by id) is valid, at most five minutes
// old, and covers this exact body.
const KEYS = new Map<string, JsonWebKey>()
export async function plaidWebhookVerified(raw: string, jwt: string, keyById: (kid: string) => Promise<JsonWebKey | null>, now = Date.now()): Promise<boolean> {
  const [h, p, s] = jwt.split('.'); if (!h || !p || !s) return false
  const head = JSON.parse(Buffer.from(h, 'base64url').toString('utf8')) as { alg?: string; kid?: string }
  if (head.alg !== 'ES256' || !head.kid) return false
  let jwk = KEYS.get(head.kid)
  if (!jwk) { const k = await keyById(head.kid); if (!k) return false; jwk = k; KEYS.set(head.kid, k) }
  const ok = verify('sha256', Buffer.from(h + '.' + p), { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))
  if (!ok) return false
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as { iat?: number; request_body_sha256?: string }
  if (!claims.iat || Math.abs(now / 1000 - claims.iat) > 300) return false
  return claims.request_body_sha256 === createHash('sha256').update(raw).digest('hex')
}
