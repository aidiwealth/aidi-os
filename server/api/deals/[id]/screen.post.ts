// Re-screen a pitch with AI. Counts against the person's hourly screening limit (Settings).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw apiError('not_found', 'Pitch not found', 404)
  await countScreening(user)
  const { screeningId } = await screenPitch(id.data)
  await audit({ event, actorUserId: user.userId, action: 'deal.rescreen', objectType: 'pitch', objectId: id.data, detail: { screening_id: screeningId } })
  return { ok: true }
})
