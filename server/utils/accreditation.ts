// Aidi serves accredited clients only. At sign-up (/aidi) a person says how they qualify and confirms it is true; no
// account is made when they do not qualify and the check is enforced. Staff then verify it (what was checked, by whom)
// and it is due again after a set number of months. Thresholds are set per country in Wealth → Settings and never go
// below the legal floor: US, the SEC accredited investor definition; Nigeria, SEC Nigeria's high-net-worth investor
// (investment assets above ₦100 million; counsel to confirm it is current).
import type { WmCountry } from './wm'

export type AccCountry = 'US' | 'NG'
export const ACC_FLOORS: Record<AccCountry, { assets: number; income: number; joint: number }> = {
  US: { assets: 1_000_000, income: 200_000, joint: 300_000 },
  NG: { assets: 100_000_000, income: 0, joint: 0 }
}
export function accredClamp(c: AccCountry, v: WmCountry): Partial<WmCountry> {
  const f = ACC_FLOORS[c]
  return { accred_assets: Math.max(Number(v.accred_assets ?? 0), f.assets), accred_income: c === 'US' ? Math.max(Number(v.accred_income ?? 0), f.income) : 0, accred_joint: c === 'US' ? Math.max(Number(v.accred_joint ?? 0), f.joint) : 0, house_min: Math.max(Number(v.house_min ?? 0), 0), accred_months: Math.min(Math.max(Math.round(Number(v.accred_months ?? 12)), 1), 60) }
}
export interface AccRules { ask: boolean; enforce: boolean; assets: number; income: number; joint: number; house_min: number; months: number; currency: 'USD' | 'NGN' }
export function accredRules(c: AccCountry, v: WmCountry): AccRules {
  const k = accredClamp(c, v)
  return { ask: !!v.accred_ask, enforce: !!v.accred_ask && !!v.accred_enforce, assets: k.accred_assets!, income: k.accred_income!, joint: k.accred_joint!, house_min: k.house_min!, months: k.accred_months!, currency: c === 'US' ? 'USD' : 'NGN' }
}
// The ways someone can qualify, per country (the sign-up shows these; staff can record the others).
export const ACC_METHODS: Record<AccCountry, string[]> = { US: ['net_worth', 'income', 'joint_income', 'licence'], NG: ['investment_assets', 'professional'] }
export const ACC_METHOD_LABEL: Record<string, string> = { net_worth: 'Net worth', income: 'Income', joint_income: 'Joint income', licence: 'Licensed professional', investment_assets: 'Investment assets', professional: 'Investment professional', entity: 'Entity', none: 'None of these' }
export interface AccAnswers { method: string; house: 'yes' | 'no' | ''; attest: boolean }
export function accredEvaluate(c: AccCountry, r: AccRules, a: AccAnswers): { met: boolean; method: string; house_min_met: boolean | null } {
  const method = [...ACC_METHODS[c], 'none'].includes(a.method) ? a.method : 'none'
  const house = r.house_min > 0 ? a.house === 'yes' : null
  return { met: method !== 'none' && !!a.attest && house !== false, method, house_min_met: house }
}
const addMonths = (m: number) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10) }
// The self-certification made at sign-up.
export async function accredSelfCertify(clientId: string, c: AccCountry, r: AccRules, a: AccAnswers, ip: string | null): Promise<void> {
  const e = accredEvaluate(c, r, a)
  await db().query(`INSERT INTO wm.accreditation (client_id, country, status, method, house_min_met, answers, thresholds, attested_at, attested_ip, reverify_on)
    VALUES ($1,$2,$3,$4,$5,$6,$7,${a.attest ? 'now()' : 'NULL'},$8,$9) ON CONFLICT (client_id) DO NOTHING`,
  [clientId, c, e.met ? 'self_certified' : 'not_met', e.method, e.house_min_met, JSON.stringify(a), JSON.stringify(r), ip, e.met ? addMonths(r.months) : null])
}
export interface AccView { status: string; method: string | null; method_label: string | null; house_min_met: boolean | null; answers: Record<string, unknown>; thresholds: Record<string, unknown>; attested_at: string | null; evidence: string | null; reviewed_by: string | null; reviewed_at: string | null; reverify_on: string | null; due: boolean; note: string | null }
export async function accredView(clientId: string): Promise<AccView | null> {
  const r = (await db().query<Omit<AccView, 'method_label' | 'due'>>(`SELECT a.status, a.method, a.house_min_met, a.answers, a.thresholds, a.attested_at, a.evidence, coalesce(p.full_name, u.email) AS reviewed_by,
      a.reviewed_at, to_char(a.reverify_on, 'YYYY-MM-DD') AS reverify_on, a.note
     FROM wm.accreditation a LEFT JOIN core.users u ON u.id = a.reviewed_by LEFT JOIN core.people p ON p.id = u.person_id WHERE a.client_id = $1`, [clientId])).rows[0]
  if (!r) return null
  return { ...r, method_label: r.method ? ACC_METHOD_LABEL[r.method] ?? r.method : null, due: !!r.reverify_on && r.reverify_on <= new Date().toISOString().slice(0, 10) }
}
// Staff record the check: verified (or rejected), how, what was checked, and when it is due again.
export async function accredReview(clientId: string, userId: string, b: { status: 'verified' | 'rejected' | 'self_certified' | 'not_met'; method: string | null; evidence: string; reverify_on: string | null; note: string }): Promise<void> {
  const c = (await db().query<{ country: AccCountry }>('SELECT country FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  if (!c) throw apiError('not_found', 'Client not found.', 404)
  await db().query(`INSERT INTO wm.accreditation (client_id, country, status, method, evidence, reviewed_by, reviewed_at, reverify_on, note)
    VALUES ($1,$2,$3,$4,$5,$6,now(),$7,$8)
    ON CONFLICT (client_id) DO UPDATE SET status = EXCLUDED.status, method = EXCLUDED.method, evidence = EXCLUDED.evidence, reviewed_by = EXCLUDED.reviewed_by, reviewed_at = now(), reverify_on = EXCLUDED.reverify_on, note = EXCLUDED.note, updated_at = now()`,
  [clientId, c.country, b.status, b.method, b.evidence || null, userId, b.reverify_on, b.note || null])
  // The record decides pre-IPO access (wm.clients.accredited): verified turns it on, not accredited turns it off.
  if (b.status === 'verified') await db().query('UPDATE wm.clients SET accredited = true, accredited_at = coalesce(accredited_at, now()), accredited_by = $2 WHERE id = $1', [clientId, userId])
  if (b.status === 'rejected' || b.status === 'not_met') await db().query('UPDATE wm.clients SET accredited = false, accredited_at = NULL, accredited_by = NULL WHERE id = $1', [clientId])
}
