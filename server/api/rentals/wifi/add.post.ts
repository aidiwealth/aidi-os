// Add past Wi-Fi guests (rentals admins): one typed in by hand, or the reviewed rows of an imported sheet. A guest
// already listed with the same email on the same day is skipped. A guest with no date gets today's.
import { z } from 'zod'
const Row = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().toLowerCase().email().max(200), phone: z.string().trim().max(40).default(''), at: z.string().datetime({ offset: true }).nullable().optional() })
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  if (!isRentalAdmin(user.roles)) throw apiError('forbidden', 'Only an admin can add guests.', 403)
  const b = z.object({ source: z.enum(['added', 'import']), rows: z.array(z.unknown()).min(1).max(5000) }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Nothing to add.')
  const strip = (s: string) => s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim()
  let added = 0, skipped = 0
  const bad: number[] = []
  for (const [i, raw] of b.data.rows.entries()) {
    const r = Row.safeParse(raw)
    if (!r.success || (r.data.at && Date.parse(r.data.at) > Date.now() + 86400000)) { bad.push(i + 1); continue }
    const at = r.data.at ?? new Date().toISOString()
    const ins = await db().query(`INSERT INTO rentals.wifi_signins (name, email, phone, page, created_at, added_by)
        SELECT $1, $2, $3, $4, $5::timestamptz, $6 WHERE NOT EXISTS (SELECT 1 FROM rentals.wifi_signins WHERE lower(email) = $2 AND (created_at AT TIME ZONE 'America/Los_Angeles')::date = ($5::timestamptz AT TIME ZONE 'America/Los_Angeles')::date)`,
      [strip(r.data.name), r.data.email, strip(r.data.phone) || '—', b.data.source, at, user.userId])
    if (ins.rowCount) added++; else skipped++
  }
  if (b.data.source === 'added' && bad.length) throw apiError('invalid', 'Check the name, email and date.')
  await audit({ event, actorUserId: user.userId, action: 'rentals.wifi_guests_added', objectType: 'organization', objectId: user.orgId ?? undefined, detail: { source: b.data.source, added, skipped, invalid: bad.length } })
  return { ok: true, added, skipped, invalid: bad.length }
})
