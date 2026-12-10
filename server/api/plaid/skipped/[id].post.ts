// Use a skipped bank account after all (a duplicate that is really a different account, or one taken out by
// mistake): it comes back on the next refresh and its payments are brought in. Optionally for a company.
// The caller must be able to see the skipped account's company (row-level security leaves hidden companies out for
// non-admins) and, when limited to some companies, it must be one of them; so must a company named for it.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  const b = z.object({ entity_id: z.string().uuid().optional() }).safeParse((await readBody(event).catch(() => ({}))) ?? {})
  if (!id.success || !b.success) throw apiError('invalid', 'Invalid request.')
  const s0 = (await db().query<{ item_id: string; account_id: string; co: string | null }>(`SELECT s.item_id, s.account_id,
      CASE WHEN s.reason = 'duplicate' THEN coalesce(k.entity_id, ki.entity_id, i.entity_id) ELSE i.entity_id END AS co
    FROM banking.plaid_skipped s JOIN banking.plaid_items i ON i.id = s.item_id
    LEFT JOIN banking.plaid_accounts k ON k.id = s.duplicate_of LEFT JOIN banking.plaid_items ki ON ki.id = k.item_id
   WHERE s.id = $1 AND s.skip AND i.wm_client_id IS NULL`, [id.data])).rows[0]
  if (!s0) throw apiError('not_found', 'Not found', 404)
  const scope = String(event.context.entityScope ?? '').split(',').filter(Boolean)
  const co = s0.co ?? await bankHomeEntityId().catch(() => null)
  if (scope.length && (!co || !scope.includes(co))) throw apiError('not_found', 'Not found', 404)
  if (b.data.entity_id) {
    const t = (await db().query<{ hidden: boolean }>('SELECT hidden FROM core.entities WHERE id = $1', [b.data.entity_id])).rows[0]
    const ok = !!t && (!t.hidden || user.roles.includes('admin')) && (!scope.length || scope.includes(b.data.entity_id)) && ((await currentOrg())?.kind !== 'company' || (await custEntities()).some((e) => e.id === b.data.entity_id))
    if (!ok) throw apiError('invalid', 'Choose one of your companies.')
  }
  const s = (await db().query<{ item_id: string; account_id: string }>('UPDATE banking.plaid_skipped SET skip = false WHERE id = $1 AND skip RETURNING item_id, account_id', [id.data])).rows[0]
  if (!s) throw apiError('not_found', 'Not found', 404)
  // Tie the connection's payments by transaction id before the account comes back, so its first sync adds only its own.
  await ensureRepaired(s.item_id)
  const it = (await db().query<{ access_token_enc: string }>('SELECT access_token_enc FROM banking.plaid_items WHERE id = $1', [s.item_id])).rows[0]
  if (it) await refreshItem(s.item_id, it.access_token_enc)
  if (b.data.entity_id) await db().query('UPDATE banking.plaid_accounts SET entity_id = $2 WHERE account_id = $1', [s.account_id, b.data.entity_id])
  // Its payments were left out so far: the connection's history is read again (payments already in are kept).
  await db().query('UPDATE banking.plaid_items SET tx_cursor = NULL, needs_sync = true WHERE id = $1', [s.item_id])
  inBackground('plaid-sync', () => syncPlaidItems())
  await audit({ event, actorUserId: user.userId, action: 'plaid.account_restored', objectType: 'plaid_item', objectId: s.item_id })
  return { ok: true }
})
