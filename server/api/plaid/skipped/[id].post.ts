// Use a skipped bank account after all (a duplicate that is really a different account, or one taken out by
// mistake): it comes back on the next refresh and its payments are brought in. Optionally for a company.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  const b = z.object({ entity_id: z.string().uuid().optional() }).safeParse((await readBody(event).catch(() => ({}))) ?? {})
  if (!id.success || !b.success) throw apiError('invalid', 'Invalid request.')
  const s = (await db().query<{ item_id: string; account_id: string }>('UPDATE banking.plaid_skipped SET skip = false WHERE id = $1 RETURNING item_id, account_id', [id.data])).rows[0]
  if (!s) throw apiError('not_found', 'Not found', 404)
  const it = (await db().query<{ access_token_enc: string }>('SELECT access_token_enc FROM banking.plaid_items WHERE id = $1', [s.item_id])).rows[0]
  if (it) await refreshItem(s.item_id, it.access_token_enc)
  if (b.data.entity_id && (await custEntities()).some((e) => e.id === b.data.entity_id)) await db().query('UPDATE banking.plaid_accounts SET entity_id = $2 WHERE account_id = $1', [s.account_id, b.data.entity_id])
  // Its payments were left out so far: the connection's history is read again (payments already in are kept).
  await db().query('UPDATE banking.plaid_items SET tx_cursor = NULL, needs_sync = true WHERE id = $1', [s.item_id])
  inBackground('plaid-sync', () => syncPlaidItems())
  await audit({ event, actorUserId: user.userId, action: 'plaid.account_restored', objectType: 'plaid_item', objectId: s.item_id })
  return { ok: true }
})
