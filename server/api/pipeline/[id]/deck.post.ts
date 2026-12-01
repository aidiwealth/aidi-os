// Upload a deal's deck (multipart "file": PDF or image, up to 25 MB). It is stored in R2 and filed in Documents under
// the deal's vehicle, noted on the timeline, and becomes the deal's deck (replacing an earlier upload as the deck; the
// earlier file stays in Documents). Screening reads it.
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
const MAX_BYTES = 25 * 1024 * 1024
const TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
const BY_EXT: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  if (!id.success) throw apiError('not_found', 'Deal not found', 404)
  const deal = (await db().query<{ company: string; vehicle_entity_id: string | null }>('SELECT company, vehicle_entity_id FROM deals.deals WHERE id = $1', [id.data])).rows[0]
  if (!deal) throw apiError('not_found', 'Deal not found', 404)
  if (Number(getRequestHeader(event, 'content-length') ?? '0') > MAX_BYTES + 1024 * 1024) throw apiError('too_large', 'The deck can be up to 25 MB.', 413)
  const f = (await readMultipartFormData(event))?.find((p) => p.name === 'file' && p.filename && p.data.length)
  if (!f) throw apiError('invalid', 'Choose the deck file.')
  const name = f.filename!.replace(/[\\/]/g, '_').slice(0, 180)
  let mime = (f.type ?? '').split(';')[0]!.trim().toLowerCase()
  if (!TYPES[mime]) mime = BY_EXT[(name.split('.').pop() ?? '').toLowerCase()] ?? ''
  const ext = TYPES[mime]
  if (!ext) throw apiError('bad_type', 'Upload the deck as a PDF or an image (PNG, JPG or WebP).')
  if (f.data.length > MAX_BYTES) throw apiError('too_large', 'The deck can be up to 25 MB.', 413)
  const docId = randomUUID(), key = 'documents/' + docId + '.' + ext
  const title = (deal.company + ' - Deck').slice(0, 200)
  const sha256 = createHash('sha256').update(f.data).digest('hex')
  await putObject({ key, body: new Uint8Array(f.data), contentType: mime })
  await db().query(`INSERT INTO core.documents (id, entity_id, title, kind, sensitivity, storage_key, mime_type, size_bytes, sha256, uploaded_by)
    VALUES ($1,$2,$3,'deck','normal',$4,$5,$6,$7,$8)`, [docId, deal.vehicle_entity_id, title, key, mime, f.data.length, sha256, user.userId])
  await db().query('UPDATE deals.deals SET deck_document_id = $2 WHERE id = $1', [id.data, docId])
  await db().query("INSERT INTO deals.deal_events (deal_id, kind, body, document_id, created_by) VALUES ($1, 'document', 'Deck uploaded', $2, $3)", [id.data, docId, user.userId])
  await audit({ event, actorUserId: user.userId, action: 'document.upload', objectType: 'document', objectId: docId, entityId: deal.vehicle_entity_id ?? undefined, detail: { title, deal: id.data, deck: true, size: f.data.length, sha256 } })
  return { ok: true, id: docId }
})
