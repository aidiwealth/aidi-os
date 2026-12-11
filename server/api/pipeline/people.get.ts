// People who can own a deal: active GPs, team members and admins.
export default defineEventHandler(async (event) => {
  await requireRole(event, 'gp', 'team')
  const r = await db().query<{ id: string; name: string }>(
    `SELECT DISTINCT u.id, p.full_name AS name FROM core.users u JOIN core.people p ON p.id = u.person_id
       JOIN core.user_roles r ON r.user_id = u.id JOIN core.memberships mm ON mm.user_id = u.id AND mm.status = 'active' WHERE u.status = 'active' AND r.role_code IN ('gp','gp2','team','admin') ORDER BY name`)
  return r.rows
})
