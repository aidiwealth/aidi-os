// Admins set how many AI screenings one person can run an hour: one number for admins and GPs, one for the team.
import { z } from 'zod'
import { SCREEN_LIMIT_MAX } from '../../utils/screen-limit'
const N = z.coerce.number().int().min(1).max(SCREEN_LIMIT_MAX)
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin')
  const d = z.object({ admin: N, team: N }).safeParse(await readBody(event))
  if (!d.success) throw apiError('invalid', 'Each limit is a whole number from 1 to ' + SCREEN_LIMIT_MAX + '.')
  await db().query("UPDATE core.organizations SET settings = settings || jsonb_build_object('screen_limit_admin', $1::int, 'screen_limit_team', $2::int) WHERE id = core.current_org()", [d.data.admin, d.data.team])
  await audit({ event, actorUserId: user.userId, action: 'settings.screen_limits', objectType: 'organization', objectId: user.orgId ?? undefined, detail: d.data })
  return { ok: true, ...d.data }
})
