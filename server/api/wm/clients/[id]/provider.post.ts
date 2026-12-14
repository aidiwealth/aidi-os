// Admins: move a client from their country's default money provider to the backup (e.g. while a provider has
// problems), or back to the default (null). Their money stays where it is; they move it themselves.
import { z } from 'zod'
const BY_COUNTRY: Record<'US' | 'NG', string[]> = { US: ['bitgo', 'bridge'], NG: ['busha', 'nomba'] }
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin')
  const id = getRouterParam(event, 'id')!
  const { provider } = z.object({ provider: z.enum(['bitgo', 'bridge', 'busha', 'nomba']).nullable() }).parse(await readBody(event))
  const c = (await db().query<{ country: 'US' | 'NG'; provider_override: string | null }>('SELECT country, provider_override FROM wm.clients WHERE id = $1', [id])).rows[0]
  if (!c) throw apiError('not_found', 'Not found', 404)
  if (provider && !BY_COUNTRY[c.country].includes(provider)) throw apiError('invalid', 'That provider is not used in ' + (c.country === 'US' ? 'the US' : 'Nigeria') + '.')
  await db().query('UPDATE wm.clients SET provider_override = $2 WHERE id = $1', [id, provider])
  await audit({ event, actorUserId: user.userId, action: 'wm.provider_override', objectType: 'wm_client', objectId: id, detail: { from: c.provider_override, to: provider } })
  return { ok: true }
})
