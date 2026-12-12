// Start a campaign: a draft in the same editor as LP reports, sent to audiences instead of as a report.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireCampaigns(event)
  const b = z.object({ title: z.string().trim().min(1).max(200), template: z.enum(['article', 'blank']).default('article') }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Give the campaign a name.')
  // The default "article" template: a navy header band (topic, title, standfirst, byline), sections with headings,
  // the sign-off, and a footer with website, X and LinkedIn icons and the unsubscribe button. Blank starts empty.
  const art = b.data.template === 'article'
  const blocks = art ? [{ type: 'text', md: 'Open with the one idea you want readers to take away, in two or three sentences.' }, { type: 'text', md: '### Your first point\nExplain it plainly. Keep paragraphs short; add a picture, chart or video between sections if it helps.' }, { type: 'text', md: '### Your second point\nWhat it means for the reader, and what to do next.' }] : []
  const r = await one<{ id: string }>("INSERT INTO financials.updates (title, period_type, period_end, created_by, blocks, kind, recipients, eyebrow, lead) VALUES ($1, 'month', current_date, $2, $3, 'campaign', $4, $5, $6) RETURNING id",
    [b.data.title, user.userId, JSON.stringify(blocks), JSON.stringify({ lists: [], stages: [], contacts: [], emails: [], audiences: [] }), art ? 'Insights' : null, art ? 'One or two sentences that tell readers what this is about and why it matters to them.' : null])
  return { ok: true, id: r.id }
})
