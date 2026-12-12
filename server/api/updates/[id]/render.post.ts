// Render blocks (a single block in the editor, or the whole email preview "viewed as" a contact).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  await requireRole(event, 'gp', 'team')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  const b = z.object({ blocks: z.array(z.any()).max(80), title: z.string().max(200).default(''), cover_id: z.string().uuid().nullable().optional(), from_name: z.string().max(120).default(''), full: z.boolean().default(false), eyebrow: z.string().max(60).nullable().optional(), lead: z.string().max(400).nullable().optional(), as_name: z.string().max(200).default(''), greeting: z.string().max(120).nullable().optional() }).safeParse(await readBody(event))
  if (!id.success || !b.success) throw apiError('invalid', 'Invalid request.')
  const base = brands().finvry.url, org = (await currentOrg())!
  const row = (await db().query<{ subject: string | null; kind: string; sent_at: string | null }>('SELECT subject, kind, sent_at FROM financials.updates WHERE id = $1', [id.data])).rows[0]
  const subject = row?.subject ?? null
  if (!b.data.full) return { html: await renderBlocks(b.data.blocks as Block[], base, subject) }
  return { html: await renderUpdateDoc({ title: b.data.title, blocks: b.data.blocks as Block[], cover_id: b.data.cover_id ?? null, from_name: b.data.from_name, subject, kind: row?.kind, eyebrow: b.data.eyebrow ?? null, lead: b.data.lead ?? null, sent_at: row?.sent_at ?? null }, { company: org.name, base: row?.kind === 'campaign' && org.kind !== 'company' ? brands().aidi.url : base, email: true, viewUrl: '#', unsubUrl: '#', logoUrl: row?.kind === 'campaign' ? (await brandingOf(org.id)).logo_url : undefined }) }
})
