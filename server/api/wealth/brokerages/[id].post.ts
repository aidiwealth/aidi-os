// Refresh a brokerage connection now, or disconnect it (its lines in Investments & AUM are kept, marked sold).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  const b = z.object({ action: z.enum(['sync', 'remove']) }).safeParse(await readBody(event))
  if (!id.success || !b.success) throw apiError('invalid', 'Invalid request.')
  const l = (await db().query<{ access_token_enc: string }>('SELECT access_token_enc FROM wealth.brokerage_links WHERE id = $1', [id.data])).rows[0]
  if (!l) throw apiError('not_found', 'Not found', 404)
  if (b.data.action === 'sync') { try { return { ok: true, positions: await syncBrokerage(id.data) } } catch (e) { throw apiError('plaid', 'The brokerage did not answer: ' + (e as Error).message, 502) } }
  await plaid('/item/remove', { access_token: decryptText(l.access_token_enc) }).catch(() => {})
  await db().query("UPDATE wealth.holdings SET status = 'sold', updated_at = now() WHERE import_key LIKE $1 AND status = 'active'", ['plaid:' + id.data + ':%'])
  await db().query('DELETE FROM wealth.brokerage_links WHERE id = $1', [id.data])
  await audit({ event, actorUserId: user.userId, action: 'wealth.brokerage_remove', objectType: 'brokerage_link', objectId: id.data })
  return { ok: true }
})
