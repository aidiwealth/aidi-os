// Download the pipeline as Excel or CSV: one row per deal with stage, terms, company details, the latest AI screening
// and the About/Traction as plain text. Follows the page's fund filter; passed deals only when asked.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  await requireRole(event, 'gp', 'team')
  const q = z.object({ format: z.enum(['csv', 'xlsx']).default('xlsx'), vehicle: z.string().uuid().optional().or(z.literal('').transform(() => undefined)), passed: z.enum(['0', '1']).default('0') }).safeParse(getQuery(event))
  if (!q.success) throw apiError('invalid', 'Choose a format.')
  const d = q.data
  const rows = (await db().query<Record<string, unknown> & { stage: string; round: string | null; recommendation: string | null; description: string | null; traction: string | null; summary: string[] | null; founders: { name?: string; role?: string }[] | null }>(
    `SELECT d.company, d.stage, d.one_liner, d.sector, d.country, d.city, d.round, d.raise_usd::text, d.valuation_usd::text, d.check_usd::text, ve.name AS vehicle, p.full_name AS owner,
            (current_date - d.stage_since::date) AS days_in_stage, d.website, d.deck_url, (d.deck_document_id IS NOT NULL) AS deck_uploaded, d.founders, d.founded, d.business_model, d.team_size,
            d.lead_investor, d.investors, d.linkedin, d.description, d.traction, d.created_at, (SELECT max(created_at) FROM deals.deal_events e WHERE e.deal_id = d.id) AS last_activity,
            s.score, s.recommendation, s.thesis_fit, s.team_score, s.market_score, s.traction_score, s.detail->'summary' AS summary, s.created_at AS screened_at
       FROM deals.deals d LEFT JOIN core.users u ON u.id = d.owner_id LEFT JOIN core.people p ON p.id = u.person_id LEFT JOIN core.entities ve ON ve.id = d.vehicle_entity_id
       LEFT JOIN LATERAL (SELECT * FROM deals.screenings x WHERE x.pitch_id = d.pitch_id ORDER BY x.created_at DESC LIMIT 1) s ON d.pitch_id IS NOT NULL
      WHERE ($1::uuid IS NULL OR d.vehicle_entity_id = $1) AND ($2 OR d.stage <> 'passed')
      ORDER BY array_position(ARRAY['screening','first_call','diligence','ic','invested','passed'], d.stage), d.stage_since DESC LIMIT 5000`, [d.vehicle ?? null, d.passed === '1'])).rows
  const out = rows.map((r) => ({ ...r, stage: STAGE_LABEL[r.stage] ?? r.stage, round: r.round ? ROUND_LABEL[r.round] ?? r.round : '', raise_usd: num(r.raise_usd as string), valuation_usd: num(r.valuation_usd as string), check_usd: num(r.check_usd as string),
    deck_uploaded: r.deck_uploaded ? 'Yes' : '', founders: (r.founders ?? []).map((f) => [f.name, f.role].filter(Boolean).join(' (') + (f.role && f.name ? ')' : '')).filter(Boolean).join('; '),
    description: plain(r.description), traction: plain(r.traction), recommendation: r.recommendation ? REC_LABEL[r.recommendation] ?? r.recommendation : '', summary: (r.summary ?? []).join(' '),
    created_at: day(r.created_at as string), last_activity: day(r.last_activity as string), screened_at: day(r.screened_at as string) }))
  const veh = d.vehicle ? (await db().query<{ name: string }>('SELECT name FROM core.entities WHERE id = $1', [d.vehicle])).rows[0]?.name : ''
  return sendTable(event, { file: 'Pipeline ' + stamp(), title: 'Pipeline' + (veh ? ' · ' + veh : ''), period: 'As of ' + stamp() + ' · ' + out.length + ' deal' + (out.length === 1 ? '' : 's') + (d.passed === '1' ? ' (with passed)' : ''), format: d.format,
    cols: [{ key: 'company', label: 'Company' }, { key: 'stage', label: 'Stage' }, { key: 'one_liner', label: 'One-liner' }, { key: 'sector', label: 'Sector' }, { key: 'country', label: 'Country' }, { key: 'city', label: 'City' },
      { key: 'round', label: 'Round' }, { key: 'raise_usd', label: 'Raising (USD)', money: true }, { key: 'valuation_usd', label: 'Valuation (USD)', money: true }, { key: 'check_usd', label: 'Our cheque (USD)', money: true },
      { key: 'vehicle', label: 'Fund' }, { key: 'owner', label: 'Owner' }, { key: 'days_in_stage', label: 'Days in stage' }, { key: 'score', label: 'AI score' }, { key: 'recommendation', label: 'AI recommendation' },
      { key: 'thesis_fit', label: 'Thesis fit /5' }, { key: 'team_score', label: 'Team /5' }, { key: 'market_score', label: 'Market /5' }, { key: 'traction_score', label: 'Traction /5' }, { key: 'summary', label: 'AI summary' }, { key: 'screened_at', label: 'Screened on' },
      { key: 'founders', label: 'Founders' }, { key: 'founded', label: 'Founded' }, { key: 'business_model', label: 'Model' }, { key: 'team_size', label: 'Team size' }, { key: 'lead_investor', label: 'Lead investor' }, { key: 'investors', label: 'Investors' },
      { key: 'website', label: 'Website' }, { key: 'linkedin', label: 'LinkedIn' }, { key: 'deck_url', label: 'Deck link' }, { key: 'deck_uploaded', label: 'Deck uploaded' },
      { key: 'description', label: 'About' }, { key: 'traction', label: 'Traction' }, { key: 'created_at', label: 'Added' }, { key: 'last_activity', label: 'Last activity' }],
    rows: out })
})
