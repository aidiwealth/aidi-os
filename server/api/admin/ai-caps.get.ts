// Admins (Aidi OS): AI limits per role, and each limited person's use in the current day or week.
const CAP_ROLES = ['gp', 'gp2', 'team', 'family', 'services', 'adviser', 'founder', 'investor', 'client', 'wealth_client']
export default defineEventHandler(async (event) => {
  await requireRole(event, 'admin')
  const org = await currentOrg()
  const caps = ((org?.settings.ai_caps ?? {}) as AiCaps)
  const people = (await db().query<{ id: string; name: string; roles: string[] }>(
    `SELECT u.id, coalesce(nullif(u.full_name, ''), u.email) AS name, array_agg(DISTINCT ur.role_code) AS roles
       FROM core.users u JOIN core.user_roles ur ON ur.user_id = u.id GROUP BY u.id, u.full_name, u.email ORDER BY 2`)).rows
  const usage = []
  for (const p of people) {
    const cap = org ? await aiUserCap(org.id, p.id, p.roles) : null
    if (cap) usage.push({ name: p.name, used: cap.used, limit: cap.limit, period: cap.period })
  }
  return { roles: CAP_ROLES, caps, usage }
})
