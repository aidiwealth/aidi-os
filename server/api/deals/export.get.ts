// Download pitches as Excel or CSV: one row per pitch with the founder's details, what they sent and the latest AI
// screening. "open" (the page's default tab) or "all"; spam is never included.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  await requireRole(event, 'gp', 'team')
  const q = z.object({ format: z.enum(['csv', 'xlsx']).default('xlsx'), filter: z.enum(['open', 'all']).default('open') }).safeParse(getQuery(event))
  if (!q.success) throw apiError('invalid', 'Choose a format.')
  const d = q.data
  const rows = (await db().query<Record<string, unknown> & { stage: string | null; status: string; recommendation: string | null; description: string; traction: string | null; summary: string[] | null; deal_stage: string | null; source: string }>(
    `SELECT p.received_at, p.company, p.founder_name, p.email, p.source, p.status, p.stage, p.sector, p.country, p.raising_usd::text, p.one_liner, p.description, p.traction, p.team, p.website, p.deck_url,
            (p.deck_document_id IS NOT NULL) AS deck_uploaded, dd.stage AS deal_stage, s.score, s.recommendation, s.thesis_fit, s.team_score, s.market_score, s.traction_score, s.detail->'summary' AS summary, s.created_at AS screened_at
       FROM deals.pitches p
       LEFT JOIN LATERAL (SELECT * FROM deals.screenings x WHERE x.pitch_id = p.id ORDER BY x.created_at DESC LIMIT 1) s ON true
       LEFT JOIN LATERAL (SELECT stage FROM deals.deals x WHERE x.pitch_id = p.id LIMIT 1) dd ON true
      WHERE p.status <> 'spam' AND ($1 OR p.status IN ('new', 'screened', 'on_hold', 'advancing'))
      ORDER BY p.received_at DESC LIMIT 5000`, [d.filter === 'all'])).rows
  const out = rows.map((r) => ({ ...r, received_at: day(r.received_at as string), source: r.source === 'pipeline' ? 'Added to pipeline' : 'Pitch form', status: PITCH_STATUS[r.status] ?? r.status,
    stage: r.stage ? ROUND_LABEL[r.stage] ?? r.stage : '', raising_usd: num(r.raising_usd as string), description: plain(r.description), traction: plain(r.traction), deck_uploaded: r.deck_uploaded ? 'Yes' : '',
    deal_stage: r.deal_stage ? STAGE_LABEL[r.deal_stage] ?? r.deal_stage : '', recommendation: r.recommendation ? REC_LABEL[r.recommendation] ?? r.recommendation : '', summary: (r.summary ?? []).join(' '), screened_at: day(r.screened_at as string) }))
  return sendTable(event, { file: 'Pitches ' + stamp(), title: 'Pitches' + (d.filter === 'all' ? ' (all)' : ' (open)'), period: 'As of ' + stamp() + ' · ' + out.length + ' pitch' + (out.length === 1 ? '' : 'es'), format: d.format,
    cols: [{ key: 'received_at', label: 'Received' }, { key: 'company', label: 'Company' }, { key: 'founder_name', label: 'Founder' }, { key: 'email', label: 'Email' }, { key: 'source', label: 'Source' },
      { key: 'status', label: 'Status' }, { key: 'deal_stage', label: 'Pipeline stage' }, { key: 'score', label: 'AI score' }, { key: 'recommendation', label: 'AI recommendation' },
      { key: 'thesis_fit', label: 'Thesis fit /5' }, { key: 'team_score', label: 'Team /5' }, { key: 'market_score', label: 'Market /5' }, { key: 'traction_score', label: 'Traction /5' }, { key: 'summary', label: 'AI summary' }, { key: 'screened_at', label: 'Screened on' },
      { key: 'stage', label: 'Stage' }, { key: 'sector', label: 'Sector' }, { key: 'country', label: 'Country' }, { key: 'raising_usd', label: 'Raising (USD)', money: true }, { key: 'one_liner', label: 'One-liner' },
      { key: 'website', label: 'Website' }, { key: 'deck_url', label: 'Deck link' }, { key: 'deck_uploaded', label: 'Deck uploaded' }, { key: 'team', label: 'Team' }, { key: 'description', label: "What they're building" }, { key: 'traction', label: 'Traction' }],
    rows: out })
})
