// How many people an update would reach with these recipients (unsubscribed contacts left out).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  const b = z.object({ lists: z.array(z.string().uuid()).max(50), stages: z.array(z.string().uuid()).max(100), contacts: z.array(z.string().uuid()).max(2000), emails: z.array(z.string().max(254)).max(500), audiences: z.array(z.string().max(80)).max(40).optional() }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Invalid recipients.')
  // Campaigns: audiences too, without unsubscribed, bounced or complained addresses.
  const id = String(getRouterParam(event, 'id') ?? '')
  const kind = /^[0-9a-f-]{36}$/.test(id) ? (await db().query<{ kind: string }>('SELECT kind FROM financials.updates WHERE id = $1', [id])).rows[0]?.kind : undefined
  const r = kind === 'campaign' ? await campaignRecipients(b.data, !!user.platform) : await resolveRecipients(b.data)
  return { count: r.length, sample: r.slice(0, 8) }
})
