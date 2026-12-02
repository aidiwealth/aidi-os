// How many AI screenings one person can run an hour, set by admins in Settings (core.organizations.settings):
// screen_limit_admin for admins and GPs (default 200), screen_limit_team for everyone else (default 20). Screening a
// pipeline deal, re-screening a pitch and "Screen all" share the one hourly count.
import type { SessionUser } from './session'
export const SCREEN_LIMIT_DEFAULTS = { admin: 200, team: 20 }
export const SCREEN_LIMIT_MAX = 1000
export async function screenLimits(): Promise<{ admin: number; team: number }> {
  const s = (await currentOrg())?.settings ?? {}
  const n = (v: unknown, d: number) => { const x = Number(v); return Number.isInteger(x) && x >= 1 && x <= SCREEN_LIMIT_MAX ? x : d }
  return { admin: n(s.screen_limit_admin, SCREEN_LIMIT_DEFAULTS.admin), team: n(s.screen_limit_team, SCREEN_LIMIT_DEFAULTS.team) }
}
export async function screenLimitFor(user: SessionUser): Promise<number> {
  const l = await screenLimits()
  return user.roles.some((r) => r === 'admin' || r === 'gp') ? l.admin : l.team
}
// Counts one screening against the person's hourly limit (throws "Too many requests" when it is used up).
export async function countScreening(user: SessionUser): Promise<void> {
  await rateLimit('ai_screen', user.userId, await screenLimitFor(user), 60 * 60 * 1000)
}
