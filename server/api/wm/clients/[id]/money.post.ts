// Staff: approve, pause or close a Finvry company's money account (approving starts its monthly add-on).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  const id = getRouterParam(event, 'id')!
  const body = await readBody(event)
  if (body?.action === 'test') {
    if (!user.roles.includes('admin')) throw apiError('forbidden', 'Only admins can mark a test account.', 403)
    const on = z.object({ on: z.boolean() }).parse(body).on
    await db().query("UPDATE wm.clients SET is_test = $2, flags = CASE WHEN $2 THEN flags ELSE '{}'::jsonb END WHERE id = $1", [id, on])
    await audit({ event, actorUserId: user.userId, action: 'wm.test_account', objectType: 'wm_client', objectId: id, detail: { on } })
    return { ok: true }
  }
  if (body?.action === 'flags') {
    const f = z.object({ flags: z.record(z.string(), z.boolean().nullable()) }).parse(body)
    const flags = await moneyFlags(id, f.flags)
    await audit({ event, actorUserId: user.userId, action: 'wm.money_flags', objectType: 'wm_client', objectId: id, detail: f.flags })
    return { ok: true, flags }
  }
  const d = z.object({ action: z.enum(['approve', 'pause', 'close']) }).parse(body)
  const out = await moneyDecide(id, d.action)
  await audit({ event, actorUserId: user.userId, action: 'wm.money_' + d.action, objectType: 'wm_client', objectId: id })
  return { ok: true, ...out }
})
