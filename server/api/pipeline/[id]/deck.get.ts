// The deal's uploaded deck image, served from the app (so the page can show it as a preview). PDFs open through the
// usual signed document link instead.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  await requireRole(event, 'gp', 'team')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw apiError('not_found', 'Not found', 404)
  const d = (await db().query<{ storage_key: string; mime_type: string }>('SELECT doc.storage_key, doc.mime_type FROM deals.deals d JOIN core.documents doc ON doc.id = d.deck_document_id WHERE d.id = $1', [id.data])).rows[0]
  if (!d || !['image/png', 'image/jpeg', 'image/webp'].includes(d.mime_type)) throw apiError('not_found', 'Not found', 404)
  setResponseHeaders(event, { 'content-type': d.mime_type, 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' })
  return Buffer.from(await getObject(d.storage_key))
})
