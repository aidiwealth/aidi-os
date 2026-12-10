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
  const currentCo = a.entity_id ?? a.item_entity ?? await bankHomeEntityId()
  if (scope.length && (!currentCo || !scope.includes(currentCo))) throw apiError('forbidden', 'You do not have access to this.', 403)
  // Tie every payment to its account by the bank's transaction id first, so the move or removal below (by account id)
  // takes all of this account's payments and none of another's.
  await ensureRepaired(a.item_id)
  if (b.data.entity_id) {
    const org = await currentOrg()
    // The company has to be one this person can see. Row-level security hides the rest. A hidden company is only
    // for an admin. On a company workspace it also has to be one of that workspace's companies.
    const target = (await db().query<{ hidden: boolean }>('SELECT hidden FROM core.entities WHERE id = $1', [b.data.entity_id])).rows[0]
    if (!target || (scope.length && !scope.includes(b.data.entity_id))) throw apiError('invalid', 'Choose one of your companies.')
    if (target.hidden && !user.roles.includes('admin')) throw apiError('forbidden', 'You do not have access to this.', 403)
    if (org?.kind === 'company' && !(await custEntities()).some((e) => e.id === b.data.entity_id)) throw apiError('invalid', 'Choose one of your companies.')
    // The account and its payments move together. If either write fails, neither stays changed.
    const client = await db().connect()
    try {
      await client.query('BEGIN')
      await client.query('UPDATE banking.plaid_accounts SET entity_id = $2 WHERE id = $1', [a.id, b.data.entity_id])
      await client.query("UPDATE banking.ledger SET entity_id = $2 WHERE source = 'bank_feed' AND plaid_account_id = $1", [a.id, b.data.entity_id])
      await client.query("UPDATE banking.balances SET entity_id = $2 WHERE source = 'bank_feed' AND plaid_account_id = $1", [a.id, b.data.entity_id])
      await client.query('UPDATE banking.accounts SET entity_id = $2 WHERE plaid_account_id = $1', [a.id, b.data.entity_id])
      await client.query('COMMIT')
    } catch (err) { await client.query('ROLLBACK'); throw err } finally { client.release() }
    await audit({ event, actorUserId: user.userId, action: 'plaid.account_moved', objectType: 'plaid_account', objectId: a.id, entityId: b.data.entity_id, detail: { label } })
    return { ok: true }
  }
  const client = await db().connect()
  try {
    await client.query('BEGIN')
    await client.query(`INSERT INTO banking.plaid_skipped (item_id, account_id, name, mask, type, subtype, currency, reason) VALUES ($1,$2,$3,$4,$5,$6,$7,'removed')
      ON CONFLICT (account_id) DO UPDATE SET skip = true, reason = 'removed', duplicate_of = NULL`, [a.item_id, a.account_id, a.name, a.mask, a.type, a.subtype, a.currency])
    // Aidi OS keeps a statement view of live accounts: it goes with the account.
    const own = (await client.query<{ id: string }>('SELECT id FROM banking.accounts WHERE plaid_account_id = $1', [a.id])).rows.map((r) => r.id)
    if (own.length) {
      await client.query('DELETE FROM banking.transactions WHERE account_id = ANY($1::uuid[])', [own])
      await client.query('DELETE FROM banking.statements WHERE account_id = ANY($1::uuid[])', [own])
      await client.query('DELETE FROM banking.accounts WHERE id = ANY($1::uuid[])', [own])
    }
    await client.query("DELETE FROM banking.ledger WHERE source = 'bank_feed' AND plaid_account_id = $1", [a.id])
    // This account's saved balances only. A shared label is a different account's cash.
    await client.query("DELETE FROM banking.balances WHERE source = 'bank_feed' AND plaid_account_id = $1", [a.id])
    await client.query('DELETE FROM banking.plaid_accounts WHERE id = $1', [a.id])
    await client.query('COMMIT')
  } catch (err) { await client.query('ROLLBACK'); throw err } finally { client.release() }
  await audit({ event, actorUserId: user.userId, action: 'plaid.account_removed', objectType: 'plaid_account', objectId: a.id, detail: { label } })
  return { ok: true }
})
