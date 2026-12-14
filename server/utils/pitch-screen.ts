// AI screening of a founder pitch against the workspace's investment thesis. The model advises; partners decide.
import { z } from 'zod'
import { mdPlain } from '../../shared/markdown'

export const PITCH_PROMPT_VERSION = 'pitch-screen-v4'

// Fairness and scoring rules shared by every workspace; the investment thesis comes from the workspace's settings.
const RULES = `Fairness rules (mandatory):
- Never treat race, ethnicity, nationality or gender as a negative factor.
- Judge only what the pitch says. Do not invent facts. If information is missing, say so in concerns and questions.

Scoring:
- thesis_fit, team, market, traction: 1 (weak) to 5 (strong).
- score: 0-100 overall.
- recommendation: "prioritise" (strong fit, a partner should look soon), "review" (worth a look), or "likely_pass" (weak fit). This is advice for partners; you never decline anyone.`

async function screeningPrompt(): Promise<string> {
  const org = await currentOrg()
  const who = org?.settings.investor_name || org?.name || 'an investment firm'
  const thesis = org?.settings.thesis?.trim() || 'No thesis has been set for this firm. Judge the general quality of the opportunity, and say in concerns that thesis fit could not be assessed.'
  return 'You screen founder pitches for ' + who + '.\n\nInvestment thesis:\n' + thesis + '\n\n' + RULES
}

// Lists the model returns as one block of text (lines or bullets) are split; over-long items are cut, not rejected.
const list = (max: number, len: number) => z.preprocess((v) => {
  let a: unknown = v
  if (typeof a === 'string') { const t = a.trim(); try { if (t.startsWith('[')) a = JSON.parse(t) } catch { /* plain text */ } if (typeof a === 'string') a = a.split(/\n+/).map((x) => x.replace(/^\s*(?:[•\-*]|\d+[.)])\s*/, '').trim()).filter(Boolean) }
  return Array.isArray(a) ? a.map((x) => String(x).trim()).filter(Boolean).map((x) => x.length > len ? x.slice(0, len - 1) + '…' : x).slice(0, max) : a
}, z.array(z.string().min(1).max(len)).max(max))
export const ScreeningSchema = z.object({
  score: z.coerce.number().int().min(0).max(100),
  recommendation: z.enum(['prioritise', 'review', 'likely_pass']),
  thesis_fit: z.coerce.number().int().min(1).max(5),
  team: z.coerce.number().int().min(1).max(5),
  market: z.coerce.number().int().min(1).max(5),
  traction: z.coerce.number().int().min(1).max(5),
  summary: list(3, 300).refine((x) => x.length >= 1, 'summary is empty'),
  strengths: list(5, 300),
  concerns: list(5, 300),
  questions_for_founder: list(5, 300),
  flags: list(5, 100)
})
export type Screening = z.infer<typeof ScreeningSchema>

const SCREENING_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['score', 'recommendation', 'thesis_fit', 'team', 'market', 'traction', 'summary', 'strengths', 'concerns', 'questions_for_founder', 'flags'],
  properties: {
    score: { type: 'integer', minimum: 0, maximum: 100 },
    recommendation: { type: 'string', enum: ['prioritise', 'review', 'likely_pass'] },
    thesis_fit: { type: 'integer', minimum: 1, maximum: 5 },
    team: { type: 'integer', minimum: 1, maximum: 5 },
    market: { type: 'integer', minimum: 1, maximum: 5 },
    traction: { type: 'integer', minimum: 1, maximum: 5 },
    summary: { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 3, description: 'Exactly three short lines a partner can read in ten seconds' },
    strengths: { type: 'array', items: { type: 'string' }, maxItems: 5 },
    concerns: { type: 'array', items: { type: 'string' }, maxItems: 5 },
    questions_for_founder: { type: 'array', items: { type: 'string' }, maxItems: 5 },
    flags: { type: 'array', items: { type: 'string' }, maxItems: 5, description: 'Short tags, e.g. "Africa debt sleeve", "outside stage", "no deck"' }
  }
}

interface PitchRow {
  id: string; company: string; website: string | null; deck_url: string | null; country: string | null; stage: string | null
  sector: string | null; raising_usd: string | null; one_liner: string; description: string; traction: string | null
  team: string | null; female_founder: boolean | null; status: string; source: string; details: PitchDetails; deck_document_id: string | null
}
// Extra company details a pitch made from a pipeline deal carries (founder pitches have none).
export interface PitchDetails { city?: string | null; founded?: number | null; business_model?: string | null; team_size?: string | null; lead_investor?: string | null; investors?: string | null; valuation_usd?: string | null; linkedin?: string | null; unchecked?: string[] }
const ROUNDS = ['pre_seed', 'seed', 'series_a', 'series_b', 'later']
interface DealRow { id: string; pitch_id: string | null; company: string; one_liner: string | null; website: string | null; deck_url: string | null; country: string | null; city: string | null; round: string | null; sector: string | null; raise_usd: string | null; valuation_usd: string | null
  description: string | null; traction: string | null; deck_document_id: string | null; founders: { name?: string; role?: string }[] | null; founded: number | null; business_model: string | null; team_size: string | null; lead_investor: string | null; investors: string | null; linkedin: string | null; ai_unchecked: string[] | null }

// A pitch made from a pipeline deal mirrors everything the deal says (the text as written in the editor). Makes the
// pitch the first time; later calls refresh it. A founder's own pitch is never overwritten. Returns the pitch id.
export async function syncDealPitch(dealId: string): Promise<string> {
  const d = (await db().query<DealRow>(`SELECT id, pitch_id, company, one_liner, website, deck_url, country, city, round, sector, raise_usd::text, valuation_usd::text, description, traction, deck_document_id, founders,
      founded, business_model, team_size, lead_investor, investors, linkedin, ai_unchecked FROM deals.deals WHERE id = $1`, [dealId])).rows[0]
  if (!d) throw apiError('not_found', 'Deal not found', 404)
  if (!(d.description ?? '').trim() && !(d.one_liner ?? '').trim()) throw apiError('too_little', 'Add a one-liner or an About first, so there is something to screen.')
  const cut = (s: string | null | undefined, n: number) => { const t = (s ?? '').trim(); return t ? t.slice(0, n) : null }
  const team = cut((d.founders ?? []).map((f) => [f.name, f.role].filter(Boolean).join(' — ')).filter(Boolean).join('\n'), 3000)
  const details: PitchDetails = { city: cut(d.city, 100), founded: d.founded, business_model: cut(d.business_model, 60), team_size: cut(d.team_size, 40), lead_investor: cut(d.lead_investor, 200),
    investors: cut(d.investors, 1000), valuation_usd: d.valuation_usd, linkedin: cut(d.linkedin, 500), unchecked: d.ai_unchecked ?? [] }
  const fields = [cut(d.company, 200), cut(d.website, 500), cut(d.deck_url, 1000), cut(d.country, 100), ROUNDS.includes(d.round ?? '') ? d.round : null, cut(d.sector, 100), d.raise_usd,
    cut(mdPlain(d.one_liner ?? ''), 300) ?? cut(d.company, 300), cut(d.description, 10000) ?? cut(d.one_liner, 10000), cut(d.traction, 5000), team, JSON.stringify(details), d.deck_document_id]
  if (d.pitch_id) {
    await db().query(`UPDATE deals.pitches SET company = $2, website = $3, deck_url = $4, country = $5, stage = $6, sector = $7, raising_usd = $8, one_liner = $9, description = $10, traction = $11, team = $12, details = $13, deck_document_id = $14
       WHERE id = $1 AND source = 'pipeline'`, [d.pitch_id, ...fields])
    return d.pitch_id
  }
  const id = (await one<{ id: string }>(
    `INSERT INTO deals.pitches (source, status, founder_name, email, company, website, deck_url, country, stage, sector, raising_usd, one_liner, description, traction, team, details, deck_document_id)
     VALUES ('pipeline', 'advancing', $1, NULL, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
    [cut(d.founders?.[0]?.name, 200) ?? 'Not given', ...fields])).id
  await db().query('UPDATE deals.deals SET pitch_id = $2 WHERE id = $1 AND pitch_id IS NULL', [d.id, id])
  return id
}

const LABEL: Record<string, string> = { company: 'company', website: 'website', one_liner: 'one-liner', description: 'what they are building', sector: 'sector', country: 'country', city: 'city', founded: 'year founded', business_model: 'business model', team_size: 'team size', founders: 'team', round: 'stage', raise_usd: 'raising', valuation_usd: 'valuation', lead_investor: 'lead investor', investors: 'investors', traction: 'traction', linkedin: 'LinkedIn' }

// An uploaded deck as a block the model can read: PDFs up to 30 MB, images up to about 3.7 MB (the API's 5 MB limit
// once encoded). Anything else is described instead, so screening still runs.
async function deckBlock(docId: string): Promise<{ block?: Record<string, unknown>; note?: string } | null> {
  const d = (await db().query<{ storage_key: string; mime_type: string; size_bytes: string }>('SELECT storage_key, mime_type, size_bytes::text FROM core.documents WHERE id = $1', [docId])).rows[0]
  if (!d) return null
  const pdf = d.mime_type === 'application/pdf', img = ['image/png', 'image/jpeg', 'image/webp'].includes(d.mime_type)
  if (!pdf && !img) return { note: 'uploaded, but not in a format that can be read here.' }
  if (Number(d.size_bytes) > (pdf ? 30 : 3.7) * 1024 * 1024) return { note: 'uploaded, but too large to read here; judge from the text.' }
  try {
    const data = Buffer.from(await getObject(d.storage_key)).toString('base64')
    return { block: pdf ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } } : { type: 'image', source: { type: 'base64', media_type: d.mime_type, data } } }
  } catch { return { note: 'uploaded, but could not be opened just now; judge from the text.' } }
}

export async function screenPitch(pitchId: string): Promise<{ screeningId: string; output: Screening }> {
  // A pitch made from a pipeline deal is refreshed from the deal first, so re-screening reads the latest details.
  const deal = (await db().query<{ id: string }>("SELECT d.id FROM deals.deals d JOIN deals.pitches p ON p.id = d.pitch_id AND p.source = 'pipeline' WHERE d.pitch_id = $1", [pitchId])).rows[0]
  if (deal) await syncDealPitch(deal.id)
  const p = await one<PitchRow>(
    'SELECT id, company, website, deck_url, country, stage, sector, raising_usd::text, one_liner, description, traction, team, female_founder, status, source, details, deck_document_id FROM deals.pitches WHERE id = $1',
    [pitchId])
  const x: PitchDetails = p.details ?? {}
  const money = (v: string | null | undefined) => (v ? '$' + Number(v).toLocaleString('en-US') : null)
  const extra = [x.city && 'City: ' + x.city, x.founded && 'Founded: ' + x.founded, x.business_model && 'Business model: ' + x.business_model, x.team_size && 'Team size: ' + x.team_size,
    x.lead_investor && 'Lead investor: ' + x.lead_investor, x.investors && 'Other investors: ' + x.investors, x.valuation_usd && 'Valuation (USD): ' + money(x.valuation_usd), x.linkedin && 'Company LinkedIn: ' + x.linkedin].filter(Boolean) as string[]
  const unchecked = (x.unchecked ?? []).map((k) => LABEL[k]).filter(Boolean)
  const deck = p.deck_document_id ? await deckBlock(p.deck_document_id) : null
  // Minimum data: no founder name, email or IP goes to the model.
  const user = [
    'Company: ' + p.company,
    'One-liner: ' + p.one_liner,
    'Stage: ' + (p.stage ? p.stage.replace('_', '-') : 'not given'),
    'Sector: ' + (p.sector ?? 'not given'),
    'Country of operation: ' + (p.country ?? 'not given'),
    'Raising (USD): ' + (p.raising_usd ?? 'not given'),
    'Website: ' + (p.website ?? 'not given'),
    deck?.block ? 'Deck: attached above. Read it and use what it shows (problem, product, traction, team) alongside the text below; text and deck may overlap.' : deck?.note ? 'Deck: ' + deck.note : 'Deck link provided: ' + (p.deck_url ? 'yes' : 'no'),
    ...(p.source === 'pipeline' ? extra : ['Female founder on the team (self-disclosed): ' + (p.female_founder === true ? 'yes' : 'not disclosed')]),
    ...(p.source === 'pipeline' ? ['', 'Source: added to the pipeline by the firm (not sent by the founder).' + (unchecked.length ? ' These details came from public web research and are not yet verified: ' + unchecked.join(', ') + '.' : '')] : []),
    '', 'What they are building:', mdPlain(p.description),
    '', 'Traction:', p.traction ? mdPlain(p.traction) : 'not given',
    '', 'Team:', p.team ?? 'not given'
  ].join('\n')
  const model = useRuntimeConfig().aiModelPitchScreen
  const { runId, output } = await runAiTool<Screening>({
    task: 'pitch_screen', model, promptVersion: PITCH_PROMPT_VERSION, inputRef: 'deals.pitches:' + p.id,
    system: await screeningPrompt(), user, userContent: deck?.block ? [deck.block, { type: 'text', text: user }] : undefined, toolName: 'record_screening',
    toolDescription: 'Record the screening of this pitch against the investment thesis.',
    jsonSchema: SCREENING_JSON_SCHEMA, schema: ScreeningSchema, maxTokens: 1500
  })
  const s = await one<{ id: string }>(
    `INSERT INTO deals.screenings (pitch_id, ai_run_id, score, recommendation, thesis_fit, team_score, market_score, traction_score, detail)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [p.id, runId, output.score, output.recommendation, output.thesis_fit, output.team, output.market, output.traction,
     JSON.stringify({ summary: output.summary, strengths: output.strengths, concerns: output.concerns, questions_for_founder: output.questions_for_founder, flags: output.flags })])
  await db().query("UPDATE deals.pitches SET status = 'screened' WHERE id = $1 AND status = 'new'", [p.id])
  await audit({ actorUserId: null, action: 'deal.screened', objectType: 'pitch', objectId: p.id, detail: { score: output.score, recommendation: output.recommendation, ai_run_id: runId } })
  return { screeningId: s.id, output }
}
