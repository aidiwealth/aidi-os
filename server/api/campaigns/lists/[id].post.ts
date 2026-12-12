// Add people to a campaign list ({ people: [{ email, name }] }) or take one off ({ remove: contact id }). New people
// are campaign-only contacts: they don't appear among LP & partner contacts.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  await requireCampaigns(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const b = z.object({ people: z.array(z.object({ email: z.string().trim().toLowerCase().email().max(254), name: z.string().trim().max(200).optional() })).max(20000).optional(), remove: z.string().uuid().optional() }).safeParse(await readBody(event))
  if (!/^[0-9a-f-]{36}$/.test(id) || !b.success) throw apiError('invalid', 'Check the email addresses.')
  if (!(await db().query("SELECT 1 FROM crm.lists WHERE id = $1 AND kind = 'marketing'", [id])).rowCount) throw apiError('not_found', 'Not found', 404)
  if (b.data.remove) { await db().query('DELETE FROM crm.list_members WHERE list_id = $1 AND contact_id = $2', [id, b.data.remove]); return { ok: true } }
  let added = 0
  for (const p of b.data.people ?? []) {
    const name = (p.name || p.email.split('@')[0]!).slice(0, 200)
    const c = (await db().query<{ id: string }>('SELECT id FROM crm.contacts WHERE lower(email) = $1 ORDER BY created_at LIMIT 1', [p.email])).rows[0]
      ?? (await db().query<{ id: string }>('INSERT INTO crm.contacts (name, email, marketing_only) VALUES ($1, $2, true) ON CONFLICT (organization_id, email) DO UPDATE SET email = EXCLUDED.email RETURNING id', [name, p.email])).rows[0]!
    const r = await db().query('INSERT INTO crm.list_members (list_id, contact_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, c.id])
    added += r.rowCount ?? 0
  }
  return { ok: true, added }
})
