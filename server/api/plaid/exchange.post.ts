// Finish connecting: swap the public token for an access token (stored encrypted) and load balances.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  const b = z.object({ public_token: z.string().min(10).max(300), institution: z.string().max(200).optional(), entity_id: z.string().uuid().optional(), replaces: z.string().uuid().optional() }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Invalid request.')
  // The company the person connected from: the connection's accounts belong to it (already-connected ones are skipped).
  // It has to be a company this person can see and, if limited to some companies, one of them; a hidden company only
  // for an admin (the database refuses it too, 203_feed_repair.sql). On a Finvry company, one of its own companies.
  if (b.data.entity_id) {
    const t = (await db().query<{ hidden: boolean }>('SELECT hidden FROM core.entities WHERE id = $1', [b.data.entity_id])).rows[0]
    const scope = String(event.context.entityScope ?? '').split(',').filter(Boolean)
    if (!t || (scope.length && !scope.includes(b.data.entity_id))) throw apiError('invalid', 'Choose one of your companies.')
    if (t.hidden && !user.roles.includes('admin')) throw apiError('forbidden', 'You do not have access to this.', 403)
    if ((await currentOrg())?.kind === 'company' && !(await custEntities()).some((e) => e.id === b.data.entity_id)) throw apiError('invalid', 'Choose one of your companies.')
  }
  const r = await plaid<{ access_token: string; item_id: string }>('/item/public_token/exchange', { public_token: b.data.public_token })
  const enc = encryptText(r.access_token)
  const row = await one<{ id: string }>('INSERT INTO banking.plaid_items (item_id, access_token_enc, institution, entity_id, created_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (item_id) DO UPDATE SET access_token_enc = EXCLUDED.access_token_enc, error = NULL, error_code = NULL RETURNING id', [r.item_id, enc, b.data.institution ?? null, b.data.entity_id ?? null, user.userId])
  let replaces = b.data.replaces && b.data.replaces !== row.id ? b.data.replaces : undefined
  await refreshItem(row.id, enc, replaces)
  // The same bank login connected again with "Connect a bank" (e.g. to bring in two years): when every account it
  // brings is one already connected on a single other connection, and it covers all of that connection's accounts, it
  // replaces that connection (two years of payments in place of the old ones, categories and companies kept) instead of
  // sitting beside it as a duplicate.
  if (!replaces) {
    const n = (await db().query<{ live: number; dup: number; olds: string[] }>(
      `SELECT (SELECT count(*) FROM banking.plaid_accounts WHERE item_id = $1)::int AS live, count(*)::int AS dup, array_agg(DISTINCT pa.item_id::text) FILTER (WHERE pa.item_id IS NOT NULL) AS olds
         FROM banking.plaid_skipped s LEFT JOIN banking.plaid_accounts pa ON pa.id = s.duplicate_of WHERE s.item_id = $1 AND s.reason = 'duplicate'`, [row.id])).rows[0]
    const old = n && !n.live && n.dup && n.olds?.length === 1 ? n.olds[0]! : undefined
    if (old) {
      const covered = (await db().query<{ missing: number }>(`SELECT count(*)::int AS missing FROM banking.plaid_accounts pa WHERE pa.item_id = $1
          AND NOT EXISTS (SELECT 1 FROM banking.plaid_skipped s WHERE s.item_id = $2 AND s.duplicate_of = pa.id)`, [old, row.id])).rows[0]?.missing === 0
      if (covered) {
        await db().query("DELETE FROM banking.plaid_skipped WHERE item_id = $1 AND reason = 'duplicate'", [row.id])
        replaces = old
        await refreshItem(row.id, enc, replaces)
      }
    }
  }
  // Notices from the bank come to this site; the first transactions are pulled after the response.
  await db().query('UPDATE banking.plaid_items SET webhook_url = $2, needs_sync = true WHERE id = $1', [row.id, getRequestURL(event).origin + '/api/public/webhooks/plaid'])
  // Reconnected for two years of history: the old connection's payments are swapped for the new one's (categories set
  // by hand carried over); otherwise the first payments are pulled now.
  if (replaces) { const rep = replaces; inBackground('plaid-replace:' + rep, () => replacePlaidItem(rep, row.id).then((r) => console.log('[plaid replace]', r))) }
  else inBackground('plaid-sync', () => syncPlaidItems())
  await audit({ event, actorUserId: user.userId, action: 'plaid.connect', objectType: 'plaid_item', objectId: row.id })
  return { ok: true, replaced: !!replaces }
})
