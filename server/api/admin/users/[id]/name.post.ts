// Change a team member's name (admins, and GPs for anyone but an admin). The name is the person's own, so it shows the same everywhere they appear.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const admin = await requireTeamManager(event)
  const id = z.string().uuid().safeParse(getRouterParam(event, 'id'))
  const b = z.object({ full_name: z.string().trim().min(1).max(200) }).safeParse(await readBody(event))
  if (!id.success || !b.success) throw apiError('invalid', 'Enter a name.')
  const u = (await db().query<{ person_id: string | null; email: string }>('SELECT u.person_id, u.email FROM core.users u JOIN core.memberships m ON m.user_id = u.id AND m.organization_id = core.current_org() WHERE u.id = $1', [id.data])).rows[0]
  if (!u) throw apiError('not_found', 'User not found', 404)
  // A GP cannot rename an admin. A name is the person's own across every workspace, so it is changed here only for
  // someone who belongs to this workspace alone; anyone else changes their own name in Account.
  await assertCanManage(admin, id.data)
  const other = await asPlatform(() => db().query('SELECT 1 FROM core.memberships WHERE user_id = $1 AND organization_id <> $2 LIMIT 1', [id.data, admin.orgId]))
  if (other.rowCount) throw apiError('forbidden', 'This person also uses another workspace, so only they can change their name (in Account).', 403)
  if (u.person_id) await db().query('UPDATE core.people SET full_name = $2 WHERE id = $1', [u.person_id, b.data.full_name])
  else {
    const p = await one<{ id: string }>("INSERT INTO core.people (full_name, email, kind) VALUES ($1, $2, 'team') ON CONFLICT (email) WHERE email IS NOT NULL DO UPDATE SET full_name = EXCLUDED.full_name RETURNING id", [b.data.full_name, u.email])
    await db().query('UPDATE core.users SET person_id = $2 WHERE id = $1', [id.data, p.id])
  }
  await audit({ event, actorUserId: admin.userId, action: 'user.rename', objectType: 'user', objectId: id.data, detail: { full_name: b.data.full_name } })
  return { ok: true }
})
