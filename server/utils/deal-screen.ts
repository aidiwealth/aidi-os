// Screening pipeline deals with AI: one deal (from its page) or every unscreened open deal ("Screen all", run in the
// background one at a time). No founder names or contact details are sent to the model.
import type { H3Event } from 'h3'
import type { SessionUser } from './session'
const REC: Record<string, string> = { prioritise: 'Prioritise', review: 'Review', likely_pass: 'Likely pass' }

export async function screenDeal(event: H3Event, user: SessionUser, dealId: string, opts: { slack?: boolean } = {}) {
  const d = (await db().query<{ id: string; company: string }>('SELECT id, company FROM deals.deals WHERE id = $1', [dealId])).rows[0]
  if (!d) throw apiError('not_found', 'Deal not found', 404)
  const pitchId = await syncDealPitch(d.id)
  const { screeningId, output } = await screenPitch(pitchId)
  await audit({ event, actorUserId: user.userId, action: 'deal.screen_pipeline', objectType: 'deal', objectId: d.id, detail: { pitch_id: pitchId, screening_id: screeningId, score: output.score } })
  if (opts.slack !== false) slack('aidi.deal_screened', 'Screened: ' + d.company + ' · ' + output.score + '/100 · ' + REC[output.recommendation], [
    ['Score', output.score + '/100'], ['Recommendation', REC[output.recommendation] ?? output.recommendation],
    ['Thesis fit', output.thesis_fit + '/5'], ['Team', output.team + '/5'], ['Market', output.market + '/5'], ['Traction', output.traction + '/5'],
    ['Summary', output.summary.join(' ')]], { label: 'Open the deal', path: '/pipeline/' + d.id, brand: 'aidi' })
  return { pitchId, company: d.company, output }
}

// Open deals (not invested or passed) never screened: no pitch yet, or a pitch with no screening.
export async function unscreenedDeals(): Promise<{ id: string; company: string }[]> {
  return (await db().query<{ id: string; company: string }>(
    `SELECT d.id, d.company FROM deals.deals d WHERE d.stage NOT IN ('invested', 'passed')
        AND (d.pitch_id IS NULL OR NOT EXISTS (SELECT 1 FROM deals.screenings s WHERE s.pitch_id = d.pitch_id))
        AND (coalesce(d.description, '') <> '' OR coalesce(d.one_liner, '') <> '') ORDER BY d.created_at LIMIT 500`)).rows
}

// One "Screen all" run per workspace at a time (per app instance).
const running = new Map<string, { total: number; done: number; failed: number; started: number }>()
export function screenAllStatus(orgId: string) { return running.get(orgId) ?? null }

export function startScreenAll(event: H3Event, user: SessionUser, deals: { id: string; company: string }[]) {
  const org = user.orgId!
  const st = { total: deals.length, done: 0, failed: 0, started: Date.now() }
  running.set(org, st)
  const run = (async () => {
    const out: { company: string; score: number; rec: string; id: string }[] = []
    let stopped = ''
    try {
      for (const d of deals) {
        try { await countScreening(user) } catch { stopped = 'Stopped at the hourly screening limit; run Screen all again later for the rest.'; break }
        try { const r = await screenDeal(event, user, d.id, { slack: false }); out.push({ company: r.company, score: r.output.score, rec: REC[r.output.recommendation] ?? r.output.recommendation, id: d.id }); st.done++ }
        catch (e) { st.failed++; console.error('[screen-all]', d.id, (e as Error).message) }
      }
    } finally {
      running.delete(org)
      if (out.length) {
        out.sort((a, b) => b.score - a.score)
        slack('aidi.deal_screened', 'Screened ' + out.length + ' pipeline deal' + (out.length === 1 ? '' : 's'), [
          ...out.slice(0, 25).map((x) => [x.company, x.score + '/100 · ' + x.rec] as [string, string]),
          ...(out.length > 25 ? [['More', String(out.length - 25) + ' more on the pipeline'] as [string, string]] : []),
          ...(st.failed ? [['Not screened', st.failed + ' failed; try those from the deal page'] as [string, string]] : []),
          ...(stopped ? [['Note', stopped] as [string, string]] : [])], { label: 'Open the pipeline', path: '/pipeline', brand: 'aidi' })
      }
    }
  })()
  event.waitUntil?.(run)
  return st
}
