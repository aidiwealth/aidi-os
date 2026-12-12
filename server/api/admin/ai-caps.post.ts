// Admins (Aidi OS): set AI limits per role. { caps: { role: { tokens, period } } } — a role left out has no limit.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin')
  const cap = z.object({ tokens: z.number().int().min(1000).max(100_000_000), period: z.enum(['day', 'week']) })
  const b = z.object({ caps: z.record(z.enum(['gp', 'gp2', 'team', 'family', 'services', 'adviser', 'founder', 'investor', 'client', 'wealth_client']), cap) }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Invalid request.')
  await db().query("UPDATE core.organizations SET settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('ai_caps', $1::jsonb) WHERE id = core.current_org()", [JSON.stringify(b.data.caps)])
  await audit({ event, actorUserId: user.userId, action: 'settings.ai_caps', objectType: 'organization', objectId: user.orgId ?? undefined, detail: b.data.caps })
  return { ok: true, caps: b.data.caps }
})
