// Delete one guest's Wi-Fi sign-in (rentals admins), e.g. when the guest asks for their details to be removed.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  if (!isRentalAdmin(user.roles)) throw apiError('forbidden', 'Only an admin can delete sign-ins.', 403)
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw apiError('not_found', 'Not found', 404)
  const r = await db().query('DELETE FROM rentals.wifi_signins WHERE id = $1', [id.data])
  if (!r.rowCount) throw apiError('not_found', 'Not found', 404)
  await audit({ event, actorUserId: user.userId, action: 'rentals.wifi_signin_deleted', objectType: 'wifi_signin', objectId: id.data })
  return { ok: true }
})
