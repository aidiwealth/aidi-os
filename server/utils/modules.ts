// Modules: features an admin can switch off. Each belongs to a group and is limited to roles.
// When a module is off, its sidebar link disappears and its pages and APIs return "not found".
import type { H3Event } from 'h3'

export interface ModuleDef { code: string; group: 'vc' | 'fin' | 'fo' | 'cs' | 'admin' | 'wm'; label: string; to: string; roles: string[]; api: string[]; pages: string[]; switchable: boolean }
export const MODULES: ModuleDef[] = [
  { code: 'pitches', group: 'vc', label: 'Pitches', to: '/deals', roles: ['gp', 'gp2', 'team'], api: ['/api/deals', '/api/public/pitch'], pages: ['/deals'], switchable: true },
  { code: 'pipeline', group: 'vc', label: 'Pipeline', to: '/pipeline', roles: ['gp', 'gp2', 'team'], api: ['/api/pipeline'], pages: ['/pipeline'], switchable: true },
  { code: 'portfolio', group: 'vc', label: 'Portfolio', to: '/portfolio', roles: ['gp', 'gp2', 'team'], api: ['/api/portfolio', '/api/public/report'], pages: ['/portfolio', '/report'], switchable: true },
  { code: 'funds', group: 'vc', label: 'Funds & LPs', to: '/funds', roles: ['gp', 'gp2', 'team'], api: ['/api/funds', '/api/vc'], pages: ['/funds'], switchable: true },
  { code: 'directory', group: 'vc', label: 'Fund services', to: '/directory', roles: ['gp', 'team', 'family', 'adviser'], api: ['/api/directory'], pages: ['/directory'], switchable: true },
  { code: 'credit', group: 'vc', label: 'Credit', to: '/credit', roles: ['gp', 'team'], api: ['/api/credit', '/api/public/cron/credit'], pages: ['/credit'], switchable: true },
  { code: 'analytics', group: 'vc', label: 'Analytics', to: '/analytics', roles: ['gp', 'gp2', 'team', 'family'], api: ['/api/analytics'], pages: ['/analytics'], switchable: true },
  { code: 'financials', group: 'fin', label: 'Financials', to: '/financials', roles: ['gp', 'gp2', 'team', 'family'], api: ['/api/financials'], pages: ['/financials'], switchable: true },
  { code: 'contacts', group: 'fin', label: 'Contacts', to: '/contacts', roles: ['gp', 'gp2', 'team'], api: ['/api/crm/contacts', '/api/crm/lists', '/api/crm/fields', '/api/crm/notes'], pages: ['/contacts'], switchable: true },
  { code: 'fundraising', group: 'fin', label: 'Fundraising', to: '/fundraising', roles: ['gp', 'gp2', 'team'], api: ['/api/fundraising', '/api/crm/pipelines', '/api/crm/deals', '/api/crm/stages', '/api/crm/meetings', '/api/crm/calendar', '/api/crm/investors'], pages: ['/fundraising'], switchable: true },
  { code: 'updates', group: 'fin', label: 'Investor updates', to: '/updates', roles: ['gp', 'gp2', 'team'], api: ['/api/updates', '/api/investors'], pages: ['/updates'], switchable: true },
  { code: 'fin_customers', group: 'fin', label: 'Customers & retention', to: '/financials/retention', roles: ['admin', 'gp', 'team', 'family'], api: ['/api/financials/customers'], pages: ['/financials/retention', '/financials/customers'], switchable: true },
  { code: 'fin_report', group: 'fin', label: 'Monthly management report', to: '/financials', roles: ['admin', 'gp', 'team'], api: ['/api/financials/mgmt-report'], pages: [], switchable: true },
  { code: 'boards', group: 'fin', label: 'Boards', to: '/financials/boards', roles: ['admin', 'gp', 'team', 'family'], api: ['/api/financials/boards'], pages: ['/financials/boards'], switchable: true },
  { code: 'decks', group: 'fin', label: 'Decks', to: '/decks', roles: ['admin', 'gp', 'gp2', 'team'], api: [], pages: ['/decks'], switchable: true },
  { code: 'equity', group: 'fin', label: 'Cap table', to: '/cap-table', roles: ['admin', 'gp', 'team'], api: ['/api/equity'], pages: ['/cap-table'], switchable: true },
  { code: 'forecast', group: 'fin', label: 'Forecast', to: '/forecast', roles: ['admin', 'gp', 'team'], api: ['/api/forecast'], pages: ['/forecast'], switchable: true },
  { code: 'banking_treasury', group: 'fin', label: 'Banking', to: '/treasury', roles: ['admin', 'gp'], api: ['/api/treasury', '/api/money'], pages: ['/treasury'], switchable: true },
  { code: 'stage_monitor', group: 'fin', label: 'Stage monitor', to: '/stage', roles: ['admin', 'gp', 'team'], api: ['/api/stage'], pages: ['/stage'], switchable: true },
  { code: 'investor_page', group: 'fin', label: 'Investor page', to: '/investor-page', roles: ['gp', 'gp2', 'team'], api: ['/api/investor-page', '/api/sharing'], pages: ['/investor-page'], switchable: true },
  { code: 'wallet', group: 'fo', label: 'Wallet', to: '/wallet', roles: ['admin', 'gp', 'team', 'family'], api: ['/api/wallet'], pages: ['/wallet'], switchable: true },
  { code: 'wealth_mgmt', group: 'wm', label: 'Wealth management', to: '/wealth-mgmt', roles: ['admin', 'gp', 'team'], api: ['/api/wm'], pages: ['/wealth-mgmt'], switchable: true },
  { code: 'secondaries', group: 'wm', label: 'Secondaries', to: '/secondaries', roles: ['admin', 'gp', 'team'], api: ['/api/secondaries'], pages: ['/secondaries'], switchable: true },
  { code: 'rentals', group: 'wm', label: 'Rental & Real Estate', to: '/rentals', roles: ['admin', 'gp', 'team'], api: ['/api/rentals'], pages: ['/rentals'], switchable: true },
  { code: 'public_markets', group: 'wm', label: 'Public markets', to: '/markets', roles: ['admin', 'gp'], api: ['/api/markets'], pages: ['/markets'], switchable: true },
  { code: 'wm_portal', group: 'wm', label: 'My wealth', to: '/w', roles: ['wealth_client'], api: ['/api/w/'], pages: ['/w'], switchable: false },
  { code: 'tax_docs', group: 'admin', label: 'Tax documents', to: '/tax-documents', roles: ['admin', 'gp', 'team'], api: ['/api/tax-docs'], pages: ['/tax-documents'], switchable: true },
  { code: 'expenses', group: 'fin', label: 'Payments', to: '/expenses', roles: ['admin', 'gp'], api: ['/api/expenses'], pages: ['/expenses'], switchable: true },
  { code: 'books', group: 'fo', label: 'Journals', to: '/books', roles: ['admin', 'gp'], api: ['/api/books'], pages: ['/books'], switchable: true },
  { code: 'deployments', group: 'fo', label: 'Deployments', to: '/deployments', roles: ['admin', 'gp'], api: ['/api/deployments'], pages: ['/deployments'], switchable: true },
  { code: 'client_raise', group: 'fin', label: 'Fundraise with us', to: '/client/raise', roles: ['admin', 'gp', 'team'], api: [], pages: [], switchable: true },
  { code: 'cs_raise', group: 'cs', label: 'Fundraising clients', to: '/services/raise', roles: ['admin', 'gp', 'team'], api: [], pages: [], switchable: true },
  { code: 'client_inbox', group: 'fo', label: 'Inbox', to: '/client/messages', roles: ['admin', 'gp', 'team', 'family'], api: [], pages: [], switchable: true },
  { code: 'company_services', group: 'fo', label: 'Services', to: '/client', roles: ['admin', 'gp', 'team', 'family'], api: ['/api/portal'], pages: ['/client'], switchable: true },
  { code: 'entities', group: 'fo', label: 'Entities', to: '/entities', roles: ['gp', 'team', 'family'], api: ['/api/entities/'], pages: ['/entities'], switchable: true },
  { code: 'documents', group: 'fo', label: 'Documents', to: '/documents', roles: ['gp', 'gp2', 'team', 'family'], api: ['/api/documents', '/api/docgen'], pages: ['/documents'], switchable: true },
  { code: 'compliance', group: 'fo', label: 'Compliance', to: '/compliance', roles: ['gp', 'team', 'family'], api: ['/api/compliance', '/api/public/cron/compliance'], pages: ['/compliance'], switchable: true },
  { code: 'meetings', group: 'fo', label: 'Meeting minutes', to: '/meetings', roles: ['gp', 'gp2', 'team', 'family'], api: ['/api/meetings'], pages: ['/meetings'], switchable: true },
  { code: 'governance', group: 'fo', label: 'Trusts & governance', to: '/governance', roles: ['family', 'gp', 'gp2'], api: ['/api/governance'], pages: ['/governance'], switchable: true },
  { code: 'banking', group: 'fo', label: 'Bank & cash', to: '/banking', roles: ['gp', 'gp2', 'family'], api: ['/api/banking'], pages: ['/banking'], switchable: true },
  { code: 'fo_analytics', group: 'fo', label: 'Analytics', to: '/family-office/analytics', roles: ['gp', 'team', 'family'], api: ['/api/fo-analytics'], pages: ['/family-office'], switchable: true },
  { code: 'wealth', group: 'fo', label: 'Investments & AUM', to: '/wealth', roles: ['gp', 'family'], api: ['/api/wealth'], pages: ['/wealth'], switchable: true },
  { code: 'live_board', group: 'fo', label: 'Live board', to: '/live', roles: ['gp', 'family'], api: ['/api/live-board'], pages: ['/live'], switchable: true },
  { code: 'tasks', group: 'admin', label: 'Tasks', to: '/tasks', roles: ['admin', 'gp', 'gp2', 'family', 'team'], api: ['/api/tasks'], pages: ['/tasks'], switchable: true },
  { code: 'notices', group: 'fo', label: 'Notices', to: '/notices', roles: ['admin', 'gp', 'team'], api: ['/api/notices'], pages: ['/notices'], switchable: true },
  { code: 'blog', group: 'admin', label: 'Blog', to: '/blog', roles: ['admin', 'gp', 'team'], api: ['/api/blog'], pages: ['/blog'], switchable: true },
  { code: 'cs_tracker', group: 'cs', label: 'Tracker', to: '/services/tracker', roles: ['team', 'gp', 'services'], api: ['/api/services/tracker'], pages: ['/services/tracker'], switchable: true },
  { code: 'cs_inbox', group: 'cs', label: 'Inbox', to: '/services/inbox', roles: ['team', 'gp', 'services'], api: ['/api/services/inbox'], pages: ['/services/inbox'], switchable: true },
  { code: 'services', group: 'cs', label: 'Jobs', to: '/services', roles: ['team', 'gp', 'services'], api: ['/api/services', '/api/public/job'], pages: ['/services', '/job'], switchable: true },
  { code: 'cs_analytics', group: 'cs', label: 'Analytics', to: '/client-services/analytics', roles: ['team', 'gp', 'services'], api: ['/api/cs-analytics'], pages: ['/client-services'], switchable: true },
  { code: 'team', group: 'admin', label: 'Team', to: '/team', roles: ['admin', 'gp'], api: ['/api/admin/users', '/api/hr'], pages: ['/team'], switchable: false },
  { code: 'campaigns', group: 'admin', label: 'Campaigns', to: '/campaigns', roles: ['admin'], api: ['/api/campaigns'], pages: ['/campaigns'], switchable: false },
  { code: 'modules', group: 'admin', label: 'Modules', to: '/modules', roles: ['admin'], api: ['/api/admin/modules'], pages: ['/modules'], switchable: false },
  { code: 'settings', group: 'admin', label: 'Settings', to: '/settings', roles: ['admin'], api: ['/api/settings'], pages: ['/settings'], switchable: false }
]
export const GROUP_LABEL: Record<ModuleDef['group'], string> = { wm: 'Wealth management', vc: 'Venture Capital', fin: 'Financials', fo: 'Family Office', cs: 'Client Services', admin: 'Administration' }

// Per workspace: modules in its plan, minus any an admin switched off. Cached for 30 seconds.
const cache = new Map<string, { at: number; on: Set<string>; plan: Set<string> }>()
async function load(): Promise<{ on: Set<string>; plan: Set<string> }> {
  const org = currentOrgId(), key = org ?? '-'
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 30_000) return hit
  let plan = new Set<string>(), off = new Set<string>()
  if (org) {
    // Plan modules, plus any a Finvry admin granted this workspace on top of its plan (settings.extra_modules).
    const p = await db().query<{ modules: string[]; extra: unknown }>("SELECT p.modules, o.settings->'extra_modules' AS extra FROM core.organizations o JOIN core.plans p ON p.code = o.plan_code WHERE o.id = core.current_org()")
    plan = new Set([...(p.rows[0]?.modules ?? []), ...(Array.isArray(p.rows[0]?.extra) ? (p.rows[0]!.extra as string[]) : [])])
    const r = await db().query<{ code: string; enabled: boolean }>('SELECT code, enabled FROM core.modules')
    off = new Set(r.rows.filter((m) => !m.enabled).map((m) => m.code))
  }
  const on = new Set(MODULES.filter((m) => !m.switchable || (plan.has(m.code) && !off.has(m.code))).map((m) => m.code))
  const v = { at: Date.now(), on, plan }
  cache.set(key, v)
  return v
}
export async function enabledModules(): Promise<Set<string>> { return (await load()).on }
export async function planModules(): Promise<Set<string>> { return (await load()).plan }
export const clearModuleCache = (): void => { cache.clear() }
// The module whose API prefix matches best (longest), so /api/financials/boards is Boards, not Financials.
export const moduleForApi = (path: string): ModuleDef | undefined => {
  let best: ModuleDef | undefined, len = -1
  for (const m of MODULES) for (const p of m.api) if ((path === p || path.startsWith(p.endsWith('/') ? p : p + '/')) && p.length > len) { best = m; len = p.length }
  return best
}
export const canUse = (m: ModuleDef, roles: string[], ov?: Record<string, string[]> | null): boolean => roles.includes('admin') || (ov?.[m.code] ?? m.roles).some((r) => roles.includes(r))
// Per-workspace overrides of which roles may use a module (set by admins on the Modules page).
export async function moduleRoleOverrides(): Promise<Record<string, string[]>> { const s = (await currentOrg())?.settings as Record<string, unknown> | undefined; const v = s?.module_roles; return v && typeof v === 'object' ? v as Record<string, string[]> : {} }

// The modules this person can use right now: switched on, and their role allowed (with the admin's per-role choices on
// the Modules page). Overview, dashboards and analytics show only these.
export async function usableModules(roles: string[], event?: H3Event): Promise<Set<string>> {
  const on = await enabledModules(), ov = await moduleRoleOverrides()
  const out = new Set(MODULES.filter((m) => on.has(m.code) && canUse(m, roles, ov)).map((m) => m.code))
  if (event) for (const c of [...out]) if (await scopeBlocks(event, c)) out.delete(c)
  if (event) { const s = (event.context.user as SessionUser | undefined) ?? await readSession(event).catch(() => null); for (const c of await blockedForUser(s)) out.delete(c) }
  return out
}
// Modules that belong to one company (Rental & Real Estate is Aidi Haven's): people limited to other companies cannot
// use them, even when their role could.
export async function scopeBlocks(event: H3Event, code: string): Promise<boolean> {
  const scope = String(event.context.entityScope ?? '').split(',').filter(Boolean)
  if (!scope.length) return false
  if (code === 'rentals') { const h = await havenEntityId(); return !!h && !scope.includes(h) }
  // Public Markets values the group's and clients' positions: not for people limited to some companies.
  if (code === 'public_markets') return true
  return false
}
export async function requireModule(event: H3Event, code: string): Promise<void> {
  if (!(await enabledModules()).has(code)) throw apiError('module_off', 'This module is switched off.', 404)
}

// Per-person access (Team page): an admin can switch features off for one member. Stored in the workspace settings as
// member_modules = { userId: [module codes] }; 'ai_analyst' is the AI analyst. Admins (and support visits) are never limited.
export const AI_ANALYST_API = ['/api/ai/analyst', '/api/ai/act', '/api/ai/chats']
export const MEMBER_FEATURES: { key: string; label: string; group: string; codes: string[] }[] = [
  { key: 'investors', label: 'Investors', group: 'Investors', codes: ['fundraising', 'contacts', 'updates', 'investor_page'] },
  { key: 'equity', label: 'Cap table', group: 'Investors', codes: ['equity'] },
  { key: 'boards', label: 'Boards', group: 'Investors', codes: ['boards'] },
  { key: 'stage_monitor', label: 'Stage monitor', group: 'Investors', codes: ['stage_monitor'] },
  { key: 'financials', label: 'Financials', group: 'Money', codes: ['financials', 'forecast', 'fin_customers', 'fin_report'] },
  { key: 'banking_treasury', label: 'Banking', group: 'Money', codes: ['banking_treasury'] },
  { key: 'documents', label: 'Documents', group: 'Company', codes: ['documents', 'decks'] },
  { key: 'compliance', label: 'Compliance', group: 'Company', codes: ['compliance', 'entities', 'meetings', 'governance'] },
  { key: 'services', label: 'Services', group: 'Company', codes: ['company_services', 'client_inbox', 'client_raise', 'wallet'] },
  { key: 'ai_analyst', label: 'AI analyst', group: 'Company', codes: ['ai_analyst'] }]
export async function memberBlocks(): Promise<Record<string, string[]>> {
  const v = ((await currentOrg())?.settings as Record<string, unknown> | undefined)?.member_modules
  return v && typeof v === 'object' ? v as Record<string, string[]> : {}
}
export async function blockedForUser(s: { userId: string; roles: string[]; support?: unknown } | null | undefined): Promise<Set<string>> {
  if (!s || s.roles.includes('admin') || s.support) return new Set()
  const b = await memberBlocks()
  return new Set(b[s.userId] ?? [])
}
