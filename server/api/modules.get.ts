// Aidi OS: money modules sit together under Financials.
const FIN_MOVE = ['expenses', 'books', 'deployments', 'banking']
const WM_MOVE = ['wealth']
// Team: admins, and on Aidi OS group-wide GPs too (see requireTeamManager).
// The modules this person can use right now (for the sidebar and page guard), plus the full list for admins.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const on = await enabledModules()
  const plan = await planModules()
  const isAdmin = user.roles.includes('admin')
  const company = (await currentOrg())?.kind === 'company'
  const paid = company ? new Set((await asPlatform(() => db().query<{ modules: string[] }>("SELECT modules FROM core.plans WHERE code IN ('company_startup', 'company_medium', 'company_scale')"))).rows.flatMap((r) => r.modules)) : new Set<string>()
  // The AI analyst comes with a paid plan on Finvry (not on Free).
  const freeCo = company && (await currentOrg())?.plan_code === 'company_free'
  const raiseOn = company && (await currentOrg())?.settings.raise_enabled === true
  const ov = await moduleRoleOverrides()
  const ops = !company && ((await currentOrg())?.settings.services_operator === true || (await currentOrg())?.settings.services_operator === 'true')
  const wmClient = user.roles.includes('wealth_client')
  const blocked = new Set<string>(); for (const m of MODULES) if (await scopeBlocks(event, m.code)) blocked.add(m.code)
  for (const c of await blockedForUser(user)) blocked.add(c)
  return MODULES.filter((m) => (m.code !== 'wm_portal' || wmClient) && (!wmClient || user.roles.some((r) => r !== 'wealth_client') || m.code === 'wm_portal')).filter((m) => (m.code !== 'client_raise' || raiseOn) && (m.code !== 'cs_raise' || ops)).map((m) => ({
    navHidden: ['analytics', 'fo_analytics', 'cs_analytics', 'fin_customers', 'fin_report'].includes(m.code),
    // Aidi OS: the fundraising module is only its data rooms, under Funds & LPs.
    ...(!company && m.code === 'fundraising' ? { to: '/fundraising?t=room' } : {}),
    code: m.code, group: !company && (m.code === 'contacts' || m.code === 'updates' || m.code === 'fundraising') ? 'vc' : !company && FIN_MOVE.includes(m.code) ? 'fin' : !company && WM_MOVE.includes(m.code) ? 'wm' : m.group, groupLabel: company ? (m.group === 'fin' ? 'Investors' : m.group === 'fo' ? 'Company' : GROUP_LABEL[m.group]) : (m.code === 'contacts' || m.code === 'updates' ? GROUP_LABEL.vc : FIN_MOVE.includes(m.code) ? GROUP_LABEL.fin : WM_MOVE.includes(m.code) ? GROUP_LABEL.wm : GROUP_LABEL[m.group]), label: company && m.code === 'directory' ? 'Trusted partners' : !company && m.code === 'contacts' ? 'LP & partner contacts' : !company && m.code === 'updates' ? 'LP reports' : !company && m.code === 'fundraising' ? 'Data rooms' : m.label, to: m.to, pages: m.pages,
    switchable: m.switchable, inPlan: !m.switchable || plan.has(m.code), enabled: on.has(m.code), usable: on.has(m.code) && canUse(m, user.roles, ov) && !blocked.has(m.code) && (m.code !== 'modules' || user.platform) && !(company && m.code === 'directory') && !(company && m.code === 'campaigns') && !(m.code === 'team' && !user.roles.includes('admin') && (company || !!String(event.context.entityScope ?? ''))),
    locked: company && !on.has(m.code) && paid.has(m.code) && canUse(m, user.roles),
    roles: isAdmin ? (ov[m.code] ?? m.roles) : undefined, defaultRoles: isAdmin ? m.roles : undefined, custom: isAdmin ? !!ov[m.code] : undefined
  })).concat([{ navHidden: true, code: 'ai_analyst', group: 'admin', groupLabel: GROUP_LABEL.admin, label: 'AI analyst', to: '/ai', pages: [], switchable: false, inPlan: true, enabled: true, usable: !blocked.has('ai_analyst') && !freeCo, locked: freeCo, roles: undefined, defaultRoles: undefined, custom: undefined } as never])
})
