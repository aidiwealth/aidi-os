// Admins: set the companies GP2 represents. { ids: entity ids }
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin')
  const b = z.object({ ids: z.array(z.string().uuid()).max(100) }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Invalid request.')
  const ok = (await db().query<{ id: string }>('SELECT id FROM core.entities WHERE id = ANY($1::uuid[])', [b.data.ids])).rows.map((r) => r.id)
  await db().query("UPDATE core.organizations SET settings = settings || jsonb_build_object('gp2_financial_entities', $1::jsonb) WHERE id = core.current_org()", [JSON.stringify(ok)])
  await audit({ event, actorUserId: user.userId, action: 'settings.gp2_entities', objectType: 'organization', objectId: user.orgId ?? undefined, detail: { ids: ok } })
  return { ok: true, selected: ok }
})
