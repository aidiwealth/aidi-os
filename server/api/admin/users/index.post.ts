// Invite someone to this workspace with one role. People already on the platform (in another workspace) are simply added.
import { z } from 'zod'
const Body = z.object({
  full_name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(254),
  role: z.enum(ROLES),
  entity_id: z.string().uuid().optional().or(z.literal('').transform(() => undefined)),
  include_subsidiaries: z.boolean().optional(),
  send_email: z.boolean().default(true)
})
export default defineEventHandler(async (event) => {
  const admin = await requireTeamManager(event)
  const b = Body.safeParse(await readBody(event))
  if (b.success) await assertCanManage(admin, null, b.data.role)
  if (b.success && b.data.role === 'admin' && b.data.entity_id) throw apiError('invalid', 'Admin covers the whole group. For one company, give GP or Team limited to it.')
  if (!b.success) throw apiError('invalid', 'Add a name, a valid email and a role.')
  const email = b.data.email.toLowerCase()
  const existing = await db().query<{ id: string }>('SELECT id FROM core.users WHERE email = $1', [email])
  if (existing.rows[0]) {
    const member = await db().query('SELECT 1 FROM core.memberships WHERE user_id = $1', [existing.rows[0].id])
    if (member.rowCount) throw apiError('exists', 'That person already has access to this workspace. Change their roles in the list instead.', 409)
  }
  const lim = await db().query<{ seat_limit: number | null; n: number }>(
    `SELECT p.seat_limit, (SELECT count(*)::int FROM core.memberships WHERE status = 'active') AS n
       FROM core.organizations o JOIN core.plans p ON p.code = o.plan_code WHERE o.id = core.current_org()`)
  const seats = lim.rows[0]
  if (seats && seats.seat_limit !== null && seats.n >= seats.seat_limit)
    throw apiError('seat_limit', 'Your plan includes ' + seats.seat_limit + ' seats and all are in use. Disable someone or upgrade your plan.', 403)
  const client = await db().connect()
  let userId: string
  try {
    await client.query('BEGIN')
    if (existing.rows[0]) userId = existing.rows[0].id
    else {
      const p = await client.query<{ id: string }>(
        `INSERT INTO core.people (full_name, email, kind) VALUES ($1, $2, $3)
         ON CONFLICT (email) WHERE email IS NOT NULL DO UPDATE SET email = EXCLUDED.email RETURNING id`, // a person already on file keeps their own name
        [b.data.full_name, email, personKind(b.data.role)])
      const u = await client.query<{ id: string }>('INSERT INTO core.users (person_id, email) VALUES ($1, $2) RETURNING id', [p.rows[0]!.id, email])
      userId = u.rows[0]!.id
    }
    await client.query('INSERT INTO core.memberships (user_id, invited_by) VALUES ($1, $2)', [userId, admin.userId])
    await client.query('INSERT INTO core.user_roles (user_id, role_code, scope_entity_id, granted_by, include_subsidiaries) VALUES ($1,$2,$3,$4,$5)',
      [userId, b.data.role, b.data.entity_id ?? null, admin.userId, b.data.entity_id ? b.data.include_subsidiaries === true : true])
    await client.query('INSERT INTO core.audit_log (actor_user_id, action, object_type, object_id, entity_id, detail, ip) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [admin.userId, 'user.invite', 'user', userId, b.data.entity_id ?? null, JSON.stringify({ email, role: b.data.role }), ipOrNull(event) ?? null])
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
  if (b.data.role === 'admin' && admin.orgId && (await isAidiOrg(admin.orgId))) slack('critical.security', email + ' was added as an admin of ' + (await orgName(admin.orgId)), [['By', admin.email]])
  let emailed = false
  if (b.data.send_email) {
    try { await sendInviteEmail(email, b.data.full_name, admin.email); emailed = true }
    catch (err) { console.error('[team] invite email failed for ' + email, err) }
  }
  return { ok: true, id: userId, emailed }
})
