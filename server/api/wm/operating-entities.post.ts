// Admins: add or change an operating entity (e.g. a future US subsidiary formed for a licence) and assign features to
// it, with no code change. The country's default entity carries new money movements in the ledger.
import { z } from 'zod'
const OP_FEATURES = ['aidi', 'aidi_business', 'aidi_money', 'advice', 'managed', 'treasury', 'brokerage', 'custody', 'fund_offers'] as const
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin')
  const b = z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(2).max(120), country: z.enum(['US', 'NG']), parent: z.string().trim().max(120).nullable().optional(), status: z.enum(['active', 'planned', 'retired']), is_default: z.boolean().default(false), features: z.array(z.enum(OP_FEATURES)).max(OP_FEATURES.length), note: z.string().trim().max(400).nullable().optional() }).parse(await readBody(event))
  if (b.is_default && b.status !== 'active') throw apiError('invalid', 'Only an active entity can be the default for its country.')
  const out = await (async () => {
    if (b.is_default) await db().query('UPDATE wm.operating_entities SET is_default = false WHERE country = $1 AND ($2::uuid IS NULL OR id <> $2)', [b.country, b.id ?? null])
    if (b.id) return (await db().query('UPDATE wm.operating_entities SET name = $2, country = $3, parent = $4, status = $5, is_default = $6, features = $7, note = $8 WHERE id = $1 RETURNING id', [b.id, b.name, b.country, b.parent ?? null, b.status, b.is_default, b.features, b.note ?? null])).rows[0]
    return (await db().query('INSERT INTO wm.operating_entities (name, country, parent, status, is_default, features, note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [b.name, b.country, b.parent ?? null, b.status, b.is_default, b.features, b.note ?? null])).rows[0]
  })()
  if (!out) throw apiError('not_found', 'Not found', 404)
  await audit({ event, actorUserId: user.userId, action: 'wm.operating_entity', objectType: 'wm_operating_entity', objectId: out.id, detail: b })
  return { ok: true, id: out.id }
})
