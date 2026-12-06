// Edit a guest's Wi-Fi sign-in (rentals admins): name, email, phone, and when they stayed or signed in.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  if (!isRentalAdmin(user.roles)) throw apiError('forbidden', 'Only an admin can edit sign-ins.', 403)
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  const b = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().toLowerCase().email().max(200), phone: z.string().trim().max(40).default(''), at: z.string().datetime({ offset: true }) }).safeParse(await readBody(event))
  if (!id.success) throw apiError('not_found', 'Not found', 404)
  if (!b.success) throw apiError('invalid', 'Check the name, email and date.')
  if (Date.parse(b.data.at) > Date.now() + 86400000) throw apiError('invalid', 'The date cannot be in the future.')
  const strip = (s: string) => s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim()
  const r = await db().query('UPDATE rentals.wifi_signins SET name = $2, email = $3, phone = $4, created_at = $5 WHERE id = $1', [id.data, strip(b.data.name), b.data.email, strip(b.data.phone) || '—', b.data.at])
  if (!r.rowCount) throw apiError('not_found', 'Not found', 404)
  await audit({ event, actorUserId: user.userId, action: 'rentals.wifi_signin_edited', objectType: 'wifi_signin', objectId: id.data })
  return { ok: true }
})
