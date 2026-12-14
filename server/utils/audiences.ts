// Campaign audiences: ready-made lists from across the workspace (team, LPs, pitch founders, portfolio, wealth clients,
// Aidi Haven Wi-Fi guests, CRM) and, for Finvry staff, Finvry's own users and leads. Each gives { email, name }.
// Keys: 'team', 'gps', 'gp2', 'family', 'lps', 'lps:<fund id>', 'lp_prospects', 'pitches', 'portfolio',
// 'wealth_clients', 'wifi', 'services_clients', 'crm_all', 'finvry_users', 'finvry_admins', 'finvry_leads'.
type Row = { email: string; name: string }
const INTERNAL = "('admin', 'gp', 'gp2', 'family', 'team', 'services')"
const roleSql = (roles: string) => `SELECT DISTINCT lower(u.email) AS email, coalesce(nullif(p.full_name, ''), u.email) AS name FROM core.memberships m JOIN core.users u ON u.id = m.user_id LEFT JOIN core.people p ON p.id = u.person_id
  JOIN core.user_roles r ON r.user_id = u.id AND r.organization_id = m.organization_id WHERE m.organization_id = core.current_org() AND m.status = 'active' AND r.role_code IN ${roles}`
const SQL: Record<string, string> = {
  team: roleSql(INTERNAL),
  gps: roleSql("('admin', 'gp')"),
  gp2: roleSql("('gp2')"),
  family: roleSql("('family')"),
  lps: "SELECT DISTINCT lower(email) AS email, coalesce(nullif(contact_name, ''), name) AS name FROM funds.lps WHERE email IS NOT NULL",
  lp_prospects: "SELECT DISTINCT lower(email) AS email, coalesce(nullif(contact_name, ''), name) AS name FROM funds.lp_prospects WHERE email IS NOT NULL",
  pitches: 'SELECT DISTINCT lower(email) AS email, founder_name AS name FROM deals.pitches',
  portfolio: 'SELECT DISTINCT lower(founder_email) AS email, founder_name AS name FROM portfolio.companies',
  wealth_clients: "SELECT DISTINCT lower(email) AS email, coalesce(nullif(contact_name, ''), name) AS name FROM wm.clients WHERE email IS NOT NULL AND status <> 'closed'",
  // Wi-Fi guests who ticked "email me news and offers" on the sign-in form (229_campaign_look_wifi_consent.sql).
  wifi: 'SELECT DISTINCT ON (lower(email)) lower(email) AS email, name FROM rentals.wifi_signins WHERE marketing_ok ORDER BY lower(email), created_at DESC',
  services_clients: 'SELECT DISTINCT lower(email) AS email, contact_name AS name FROM services.clients',
  crm_all: 'SELECT DISTINCT lower(email) AS email, name FROM crm.contacts WHERE subscribed AND email IS NOT NULL'
}
// Finvry's own users (every company workspace) and sales leads: Finvry staff only (asPlatform).
const PLATFORM_SQL: Record<string, string> = {
  finvry_users: "SELECT DISTINCT lower(u.email) AS email, coalesce(nullif(p.full_name, ''), u.email) AS name FROM core.memberships m JOIN core.users u ON u.id = m.user_id LEFT JOIN core.people p ON p.id = u.person_id JOIN core.organizations o ON o.id = m.organization_id WHERE o.kind = 'company' AND m.status = 'active'",
  finvry_admins: "SELECT DISTINCT lower(u.email) AS email, coalesce(nullif(p.full_name, ''), u.email) AS name FROM core.memberships m JOIN core.users u ON u.id = m.user_id LEFT JOIN core.people p ON p.id = u.person_id JOIN core.organizations o ON o.id = m.organization_id JOIN core.user_roles r ON r.user_id = u.id AND r.organization_id = o.id WHERE o.kind = 'company' AND m.status = 'active' AND r.role_code = 'admin'",
  finvry_leads: "SELECT DISTINCT lower(contact_email) AS email, coalesce(nullif(contact_name, ''), contact_email) AS name FROM platform.leads WHERE contact_email IS NOT NULL"
}
export interface AudienceDef { key: string; label: string; group: string; n: number }
const LABEL: Record<string, [string, string]> = {
  team: ['All team members', 'The Aidi Group'], gps: ['All GPs', 'The Aidi Group'], gp2: ['GP2s', 'The Aidi Group'], family: ['Family', 'The Aidi Group'],
  crm_all: ['All CRM contacts (subscribed)', 'The Aidi Group'],
  lps: ['All LPs', 'Aidi Ventures'], lp_prospects: ['LP prospects', 'Aidi Ventures'], pitches: ['Pitch founders', 'Aidi Ventures'], portfolio: ['Portfolio founders', 'Aidi Ventures'],
  wealth_clients: ['Wealth clients', 'Aidi Wealth'], wifi: ['Wi-Fi guests (agreed to emails)', 'Aidi Haven'], services_clients: ['Service clients', 'Client services'],
  finvry_users: [('All ' + businessName() + ' users'), businessName()], finvry_admins: [(businessName() + ' company admins'), businessName()], finvry_leads: [(businessName() + ' sales leads'), businessName()]
}
async function rowsFor(key: string, platform: boolean): Promise<Row[]> {
  const safe = async (f: () => Promise<Row[]>) => { try { return await f() } catch { return [] } }
  if (key.startsWith('lps:')) {
    const fund = key.slice(4); if (!/^[0-9a-f-]{36}$/.test(fund)) return []
    return safe(async () => (await db().query<Row>("SELECT DISTINCT lower(l.email) AS email, coalesce(nullif(l.contact_name, ''), l.name) AS name FROM funds.lps l JOIN funds.commitments c ON c.lp_id = l.id WHERE c.fund_id = $1 AND l.email IS NOT NULL", [fund])).rows)
  }
  if (SQL[key]) return safe(async () => (await db().query<Row>(SQL[key]!)).rows)
  if (PLATFORM_SQL[key] && platform) return safe(async () => (await asPlatform(() => db().query<Row>(PLATFORM_SQL[key]!))).rows)
  return []
}
export async function audienceRows(keys: string[], platform: boolean): Promise<Row[]> {
  const out = new Map<string, string>()
  for (const k of keys) for (const r of await rowsFor(k, platform)) { const e = (r.email ?? '').trim().toLowerCase(); if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !out.has(e)) out.set(e, r.name || e.split('@')[0]!) }
  return [...out.entries()].map(([email, name]) => ({ email, name }))
}
// Every audience this person can pick, with how many people are in it (empty ones still listed so it's clear).
export async function audienceList(platform: boolean): Promise<AudienceDef[]> {
  const out: AudienceDef[] = []
  for (const k of Object.keys(SQL)) out.push({ key: k, label: LABEL[k]![0], group: LABEL[k]![1], n: (await rowsFor(k, platform)).length })
  try {
    const funds = (await db().query<{ id: string; name: string }>('SELECT f.id, e.name FROM funds.funds f JOIN core.entities e ON e.id = f.entity_id ORDER BY e.name')).rows
    for (const f of funds) out.push({ key: 'lps:' + f.id, label: 'LPs · ' + f.name, group: 'Aidi Ventures', n: (await rowsFor('lps:' + f.id, platform)).length })
  } catch { /* no funds */ }
  if (platform) for (const k of Object.keys(PLATFORM_SQL)) out.push({ key: k, label: LABEL[k]![0], group: LABEL[k]![1], n: (await rowsFor(k, true)).length })
  return out
}
// Addresses a campaign must never go to again (unsubscribed, bounced, complained).
export async function suppressed(): Promise<Set<string>> {
  return new Set((await db().query<{ email: string }>('SELECT email FROM financials.email_suppressions')).rows.map((r) => r.email))
}
// Everyone a campaign goes to: its CRM picks and audiences, without unsubscribed, bounced or complained addresses.
export async function campaignRecipients(r: Recipients, platform: boolean): Promise<Row[]> {
  const out = new Map<string, string>()
  for (const x of await resolveRecipients({ lists: r.lists ?? [], stages: r.stages ?? [], contacts: r.contacts ?? [], emails: r.emails ?? [] })) out.set(x.email, x.name)
  for (const x of await audienceRows(r.audiences ?? [], platform)) if (!out.has(x.email)) out.set(x.email, x.name)
  const off = await suppressed()
  const unsub = new Set((await db().query<{ email: string }>('SELECT lower(email) AS email FROM crm.contacts WHERE NOT subscribed')).rows.map((x) => x.email))
  return [...out.entries()].filter(([e]) => !off.has(e) && !unsub.has(e)).map(([email, name]) => ({ email, name }))
}
// Sending health over the last 30 days of campaigns: bounce and complaint rates. Above the pause limits new campaign
// sends stop until an admin cleans the lists, so the sending domain keeps its reputation (mail providers start
// blocking around 5% bounces or 0.3% complaints).
export const HEALTH = { bounceWarn: 0.02, bouncePause: 0.05, complaintWarn: 0.001, complaintPause: 0.003 }
export async function sendHealth(): Promise<{ sent: number; bounced: number; complained: number; failed: number; unsubscribed: number; bounce_rate: number; complaint_rate: number; state: 'ok' | 'warn' | 'paused'; suppressed: number }> {
  const r = (await db().query<{ sent: number; bounced: number; complained: number; failed: number; unsubscribed: number }>(
    `SELECT count(*)::int AS sent, count(*) FILTER (WHERE s.delivery = 'bounced')::int AS bounced, count(*) FILTER (WHERE s.delivery = 'complained')::int AS complained,
       count(*) FILTER (WHERE s.delivery = 'failed')::int AS failed, count(*) FILTER (WHERE s.unsubscribed_at IS NOT NULL)::int AS unsubscribed
       FROM financials.update_sends s JOIN financials.updates u ON u.id = s.update_id WHERE u.kind = 'campaign' AND s.sent_at > now() - interval '30 days'`)).rows[0]!
  const n = (await db().query<{ n: number }>('SELECT count(*)::int AS n FROM financials.email_suppressions')).rows[0]!.n
  const br = r.sent ? r.bounced / r.sent : 0, cr = r.sent ? r.complained / r.sent : 0
  const state = r.sent >= 50 && (br >= HEALTH.bouncePause || cr >= HEALTH.complaintPause) ? 'paused' : (br >= HEALTH.bounceWarn || cr >= HEALTH.complaintWarn) ? 'warn' : 'ok'
  return { ...r, bounce_rate: br, complaint_rate: cr, state, suppressed: n }
}
// Campaigns are an Aidi OS admin tool (also Finvry staff, whose console lives in Aidi OS).
export async function requireCampaigns(event: import('h3').H3Event) {
  const user = await requireRole(event, 'admin')
  if ((await currentOrg())?.kind === 'company') throw apiError('forbidden', 'Campaigns are on Aidi OS only.', 403)
  return user
}
