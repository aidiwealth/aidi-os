// How long guest Wi-Fi sign-ins are kept (rentals admins): a number of days, or null to keep them indefinitely.
// A shorter period removes older sign-ins straight away.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  if (!isRentalAdmin(user.roles)) throw apiError('forbidden', 'Only an admin can change this.', 403)
  const b = z.object({ keep_days: z.union([z.null(), z.number().int().refine((v) => (WIFI_KEEP_CHOICES as readonly number[]).includes(v))]) }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Choose how long to keep sign-ins.')
  const org = await currentOrg()
  if (!org) throw apiError('not_found', 'Workspace not found', 404)
  await db().query("UPDATE core.organizations SET settings = CASE WHEN $1::int IS NULL THEN settings - 'rentals_wifi_keep_days' ELSE settings || jsonb_build_object('rentals_wifi_keep_days', $1::int) END WHERE id = core.current_org()", [b.data.keep_days])
  const removed = await pruneWifiSignins(org.id, b.data.keep_days)
  await audit({ event, actorUserId: user.userId, action: 'rentals.wifi_retention', objectType: 'organization', objectId: org.id, detail: { keep_days: b.data.keep_days, removed } })
  return { ok: true, removed }
})
