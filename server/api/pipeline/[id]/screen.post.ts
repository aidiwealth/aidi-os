// Screen a pipeline deal with AI, as pitches are. A deal added by hand gets a pitch made from everything the deal says
// (it then shows on the Pitches page, already in the pipeline); every screening refreshes that pitch from the deal
// first. The score goes to Slack. Counts against the person's hourly screening limit (Settings).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw apiError('not_found', 'Deal not found', 404)
  await countScreening(user)
  const r = await screenDeal(event, user, id.data)
  return { ok: true, pitch_id: r.pitchId }
})
