// Save an update (autosave from the editor), or publish / unpublish it on the investor page.
import { z } from 'zod'
const Block: z.ZodType<unknown> = z.lazy(() => z.object({ type: z.enum(['text', 'chart', 'two_charts', 'metrics_table', 'image', 'video', 'file', 'deck', 'sectors']), md: z.string().max(20000).optional(), title: z.string().max(200).optional(),
  metrics: z.array(z.string().max(40)).max(6).optional(), period: z.enum(['month', 'quarter', 'year']).optional(), count: z.number().int().min(1).max(36).optional(), left: Block.optional(), right: Block.optional(),
  media_id: z.string().uuid().optional(), caption: z.string().max(300).optional(), url: z.string().max(500).optional(), name: z.string().max(200).optional(),
  // Chart numbers in full; a picture's link; a video's picture (its own snapshot or an uploaded one).
  full: z.boolean().optional(), link: z.string().max(500).regex(/^(https?:\/\/\S+)?$/i).optional(), thumb: z.enum(['none', 'auto', 'upload']).optional(),
  thumb_url: z.string().max(500).regex(/^https:\/\/(i\.ytimg\.com|img\.youtube\.com|i\.vimeocdn\.com|cdn\.loom\.com)\//).optional(), thumb_id: z.string().uuid().optional() }))
const Body = z.object({ eyebrow: z.string().trim().max(60).nullable().optional(), lead: z.string().trim().max(400).nullable().optional(), subject: z.string().regex(/^(group|entity:[0-9a-f-]{36}|company:[0-9a-f-]{36})$/).nullable().optional(), title: z.string().trim().min(1).max(200), blocks: z.array(Block).max(80).optional(), cover_id: z.string().uuid().nullable().optional(), from_name: z.string().trim().max(120).optional(), greeting: z.string().trim().max(120).nullable().optional(),
  recipients: z.object({ lists: z.array(z.string().uuid()).max(50), stages: z.array(z.string().uuid()).max(100), contacts: z.array(z.string().uuid()).max(2000), emails: z.array(z.string().max(254)).max(500), audiences: z.array(z.string().max(80)).max(40).optional() }).optional(),
  highlights: z.string().max(4000).optional(), challenges: z.string().max(4000).optional(), asks: z.string().max(2000).optional(), status: z.enum(['draft', 'published']).optional() })
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  const b = Body.safeParse(await readBody(event))
  if (!id.success || !b.success) throw apiError('invalid', 'Check the update.')
  const d = b.data
  if (d.status === 'published' && !(d.blocks ?? []).length && !(await db().query("SELECT 1 FROM financials.updates WHERE id = $1 AND blocks <> '[]'::jsonb", [id.data])).rowCount) throw apiError('invalid', 'Add some content before publishing.')
  const r = await db().query(`UPDATE financials.updates SET title = $2, blocks = coalesce($3, blocks), cover_id = CASE WHEN $4 THEN $5 ELSE cover_id END, from_name = coalesce($6, from_name), recipients = coalesce($7, recipients),
      highlights = coalesce($8, highlights), challenges = coalesce($9, challenges), asks = coalesce($10, asks), status = coalesce($11, status),
      published_at = CASE WHEN $11 = 'published' THEN coalesce(published_at, now()) WHEN $11 = 'draft' THEN NULL ELSE published_at END, greeting = CASE WHEN $12 THEN $13 ELSE greeting END, updated_at = now() WHERE id = $1`,
    [id.data, d.title, d.blocks ? JSON.stringify(d.blocks) : null, d.cover_id !== undefined, d.cover_id ?? null, d.from_name ?? null, d.recipients ? JSON.stringify(d.recipients) : null, d.highlights ?? null, d.challenges ?? null, d.asks ?? null, d.status ?? null, d.greeting !== undefined, d.greeting ?? null])
  if (!r.rowCount) throw apiError('not_found', 'Not found', 404)
  if (d.eyebrow !== undefined || d.lead !== undefined) await db().query('UPDATE financials.updates SET eyebrow = CASE WHEN $2 THEN $3 ELSE eyebrow END, lead = CASE WHEN $4 THEN $5 ELSE lead END WHERE id = $1', [id.data, d.eyebrow !== undefined, d.eyebrow || null, d.lead !== undefined, d.lead || null])
  if (d.subject !== undefined && (await currentOrg())!.kind !== 'company') await db().query('UPDATE financials.updates SET subject = $2 WHERE id = $1', [id.data, d.subject])
  if (d.status) await audit({ event, actorUserId: user.userId, action: 'updates.' + d.status, objectType: 'update', objectId: id.data })
  return { ok: true }
})
