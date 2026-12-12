// Add addresses to the do-not-email list, or take one off ({ remove: email }).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  await requireCampaigns(event)
  const b = z.object({ add: z.array(z.string().trim().toLowerCase().email()).max(2000).optional(), remove: z.string().trim().toLowerCase().email().optional() }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Check the email addresses.')
  for (const e of b.data.add ?? []) await db().query("INSERT INTO financials.email_suppressions (email, reason) VALUES ($1, 'manual') ON CONFLICT DO NOTHING", [e])
  if (b.data.remove) await db().query('DELETE FROM financials.email_suppressions WHERE email = $1', [b.data.remove])
  return { ok: true }
})
