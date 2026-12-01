// Screen a pipeline deal with AI, as pitches are. A deal added by hand gets a pitch made from everything the deal says
// (it then shows on the Pitches page, already in the pipeline); every screening refreshes that pitch from the deal first. The score goes
// to Slack. No founder names or contact details are sent to the model.
import { z } from 'zod'
const REC: Record<string, string> = { prioritise: 'Prioritise', review: 'Review', likely_pass: 'Likely pass' }
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw apiError('not_found', 'Deal not found', 404)
  await rateLimit('deal_screen', user.userId, 20, 60 * 60 * 1000)
  const d = (await db().query<{ id: string; company: string }>('SELECT id, company FROM deals.deals WHERE id = $1', [id.data])).rows[0]
  if (!d) throw apiError('not_found', 'Deal not found', 404)
  const pitchId = await syncDealPitch(d.id)
  const { screeningId, output } = await screenPitch(pitchId)
  await audit({ event, actorUserId: user.userId, action: 'deal.screen_pipeline', objectType: 'deal', objectId: d.id, detail: { pitch_id: pitchId, screening_id: screeningId, score: output.score } })
  slack('aidi.deal_screened', 'Screened: ' + d.company + ' · ' + output.score + '/100 · ' + REC[output.recommendation], [
    ['Score', output.score + '/100'], ['Recommendation', REC[output.recommendation] ?? output.recommendation],
    ['Thesis fit', output.thesis_fit + '/5'], ['Team', output.team + '/5'], ['Market', output.market + '/5'], ['Traction', output.traction + '/5'],
    ['Summary', output.summary.join(' ')]], { label: 'Open the deal', path: '/pipeline/' + d.id, brand: 'aidi' })
  return { ok: true, pitch_id: pitchId }
})
