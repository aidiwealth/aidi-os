// Staff: approve, pause or close a Finvry company's money account (approving starts its monthly add-on).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  const id = getRouterParam(event, 'id')!
  const d = z.object({ action: z.enum(['approve', 'pause', 'close']) }).parse(await readBody(event))
  const out = await moneyDecide(id, d.action)
  await audit({ event, actorUserId: user.userId, action: 'wm.money_' + d.action, objectType: 'wm_client', objectId: id })
  return { ok: true, ...out }
})
