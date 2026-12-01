// Stop using the uploaded file as the deal's deck. The file itself stays in Documents.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw apiError('not_found', 'Deal not found', 404)
  const r = await db().query('UPDATE deals.deals SET deck_document_id = NULL WHERE id = $1', [id.data])
  if (!r.rowCount) throw apiError('not_found', 'Deal not found', 404)
  await audit({ event, actorUserId: user.userId, action: 'deal.deck_removed', objectType: 'deal', objectId: id.data })
  return { ok: true }
})
