// Guest Wi-Fi sign-ins from aidihaven.com: newest first, searchable by name, email or phone; ?format=csv|xlsx downloads
// them. Also how long they are kept (null = indefinitely) and whether this person may change that.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  const q = z.object({ q: z.string().trim().max(120).optional(), format: z.enum(['csv', 'xlsx']).optional(), page: z.coerce.number().int().min(1).max(500).default(1) }).safeParse(getQuery(event))
  if (!q.success) throw apiError('invalid', 'Invalid request.')
  const d = q.data, like = d.q ? '%' + d.q.replace(/[%_\\]/g, '\\$&') + '%' : null
  const keep = wifiRetentionDays((await currentOrg())?.settings)
  const where = 'WHERE ($1::text IS NULL OR name ILIKE $1 OR email ILIKE $1 OR phone ILIKE $1)'
  if (d.format) {
    const rows = (await db().query<{ created_at: string; name: string; email: string; phone: string; page: string }>(`SELECT to_char(created_at AT TIME ZONE 'America/Los_Angeles', 'YYYY-MM-DD HH24:MI') AS created_at, name, email, phone, page FROM rentals.wifi_signins ${where} ORDER BY created_at DESC LIMIT 20000`, [like])).rows
    return sendTable(event, { file: 'Wi-Fi guests ' + new Date().toISOString().slice(0, 10), title: 'Aidi Haven Wi-Fi guests', period: rows.length + ' sign-in' + (rows.length === 1 ? '' : 's') + (d.q ? ' matching "' + d.q + '"' : ''), format: d.format,
      cols: [{ key: 'created_at', label: 'Signed in (PT)' }, { key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' }, { key: 'page', label: 'Page' }], rows })
  }
  const per = 50
  const total = Number((await db().query<{ n: string }>(`SELECT count(*) AS n FROM rentals.wifi_signins ${where}`, [like])).rows[0]?.n ?? 0)
  const rows = (await db().query(`SELECT id, created_at, name, email, phone, page, marketing_ok FROM rentals.wifi_signins ${where} ORDER BY created_at DESC LIMIT ${per} OFFSET $2`, [like, (d.page - 1) * per])).rows
  const week = Number((await db().query<{ n: string }>("SELECT count(*) AS n FROM rentals.wifi_signins WHERE created_at > now() - interval '7 days'")).rows[0]?.n ?? 0)
  return { rows, total, per, page: d.page, week, keep_days: keep, choices: WIFI_KEEP_CHOICES, admin: isRentalAdmin(user.roles) }
})
