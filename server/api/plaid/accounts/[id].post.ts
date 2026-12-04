// One live bank account: move it to another company in the workspace ({ entity_id }), or take it out ({ remove:
// true }) when it is not this workspace's (it stays connected at the bank, but its balance and payments are left out
// and it is not brought back on refresh; it can be used again from Manage).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  const b = z.object({ entity_id: z.string().uuid().optional(), remove: z.literal(true).optional() }).refine((x) => !!x.entity_id !== !!x.remove).safeParse(await readBody(event))
  if (!id.success || !b.success) throw apiError('invalid', 'Invalid request.')
  const a = (await db().query<{ id: string; item_id: string; account_id: string; name: string; mask: string | null; type: string | null; subtype: string | null; currency: string; institution: string | null; entity_id: string | null; item_entity: string | null }>(
    'SELECT a.id, a.item_id, a.account_id, a.name, a.mask, a.type, a.subtype, a.currency, i.institution, a.entity_id, i.entity_id AS item_entity FROM banking.plaid_accounts a JOIN banking.plaid_items i ON i.id = a.item_id WHERE a.id = $1 AND i.wm_client_id IS NULL', [id.data])).rows[0]
  if (!a) throw apiError('not_found', 'Account not found', 404)
  const label = feedLabel(a.institution, a)
  // Someone limited to some companies can change an account only while it is one of those companies.
  const scope = String(event.context.entityScope ?? '').split(',').filter(Boolean)
  const currentCo = a.entity_id ?? a.item_entity ?? await companyEntityId()
  if (scope.length && (!currentCo || !scope.includes(currentCo))) throw apiError('forbidden', 'You do not have access to this.', 403)
  if (b.data.entity_id) {
    const org = await currentOrg()
    const ok = org?.kind === 'company' ? (await custEntities()).some((e) => e.id === b.data.entity_id) : !!(await db().query('SELECT 1 FROM core.entities WHERE id = $1', [b.data.entity_id])).rowCount
    if (!ok || (scope.length && !scope.includes(b.data.entity_id))) throw apiError('invalid', 'Choose one of your companies.')
    await db().query('UPDATE banking.plaid_accounts SET entity_id = $2 WHERE id = $1', [a.id, b.data.entity_id])
    // Only this account's payments and balances follow it. A shared label is not enough.
    await db().query("UPDATE banking.ledger SET entity_id = $2 WHERE source = 'bank_feed' AND plaid_account_id = $1", [a.id, b.data.entity_id])
    await db().query("UPDATE banking.balances SET entity_id = $2 WHERE source = 'bank_feed' AND plaid_account_id = $1", [a.id, b.data.entity_id]).catch(() => {})
    await db().query('UPDATE banking.accounts SET entity_id = $2 WHERE plaid_account_id = $1', [a.id, b.data.entity_id]).catch(() => {})
    await audit({ event, actorUserId: user.userId, action: 'plaid.account_moved', objectType: 'plaid_account', objectId: a.id, entityId: b.data.entity_id, detail: { label } })
    return { ok: true }
  }
  await db().query(`INSERT INTO banking.plaid_skipped (item_id, account_id, name, mask, type, subtype, currency, reason) VALUES ($1,$2,$3,$4,$5,$6,$7,'removed')
    ON CONFLICT (account_id) DO UPDATE SET skip = true, reason = 'removed', duplicate_of = NULL`, [a.item_id, a.account_id, a.name, a.mask, a.type, a.subtype, a.currency])
  // Aidi OS keeps a statement view of live accounts: it goes with the account.
  const own = (await db().query<{ id: string }>('SELECT id FROM banking.accounts WHERE plaid_account_id = $1', [a.id])).rows.map((r) => r.id)
  if (own.length) {
    await db().query('DELETE FROM banking.transactions WHERE account_id = ANY($1::uuid[])', [own])
    await db().query('DELETE FROM banking.statements WHERE account_id = ANY($1::uuid[])', [own])
    await db().query('DELETE FROM banking.accounts WHERE id = ANY($1::uuid[])', [own])
  }
  await db().query("DELETE FROM banking.ledger WHERE source = 'bank_feed' AND plaid_account_id = $1", [a.id])
  await db().query("DELETE FROM banking.balances WHERE source = 'bank_feed' AND (plaid_account_id = $1 OR (plaid_account_id IS NULL AND account_label = $2))", [a.id, label]).catch(() => {})
  await db().query('DELETE FROM banking.plaid_accounts WHERE id = $1', [a.id])
  await audit({ event, actorUserId: user.userId, action: 'plaid.account_removed', objectType: 'plaid_account', objectId: a.id, detail: { label } })
  return { ok: true }
})
