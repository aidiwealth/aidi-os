// Create, rename or delete a campaign list ({ name } / { id, name } / { id, delete: true }). Deleting a list keeps
// the people (they may be in other lists or be LP & partner contacts).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  await requireCampaigns(event)
  const b = z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1).max(80).optional(), delete: z.boolean().optional() }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Give the list a name.')
  const d = b.data
  try {
    if (d.id && d.delete) { await db().query("DELETE FROM crm.lists WHERE id = $1 AND kind = 'marketing'", [d.id]); return { ok: true } }
    if (d.id && d.name) { await db().query("UPDATE crm.lists SET name = $2 WHERE id = $1 AND kind = 'marketing'", [d.id, d.name]); return { ok: true, id: d.id } }
    if (!d.name) throw apiError('invalid', 'Give the list a name.')
    return { ok: true, id: (await one<{ id: string }>("INSERT INTO crm.lists (name, kind) VALUES ($1, 'marketing') RETURNING id", [d.name])).id }
  } catch (e) { if (String((e as Error).message).includes('duplicate')) throw apiError('exists', 'A list with that name already exists (campaign or LP list).', 409); throw e }
})
