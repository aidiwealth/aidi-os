// Aidi Business switches. Each one has a global setting per country (Wealth → Settings) and can be overridden for one
// company (staff, on the company's client page), so a pilot company can be switched on without opening it to everyone.
export const BIZ_FLAGS = {
  usd_account: { t: 'USD account and payouts', d: 'US company track: account details, money in, dollar and USDC payouts', def: true, where: 'US' },
  ng_company_track: { t: 'Nigerian company track', d: 'Onboarding and verification of Nigerian-registered companies', def: false, where: 'NG' },
  naira_conversion: { t: 'Naira conversion', d: 'Naira in and naira out through the naira partner', def: false, where: 'NG' },
  usdt_balances: { t: 'USDT balances', d: 'Holding USDT. Off: every stablecoin balance is USDC', def: false, where: 'both' },
  treasury: { t: 'Fixed-rate treasury', d: 'Company cash in Aidi Wealth fixed-rate plans', def: false, where: 'both' },
  rate_display: { t: 'Rate display', d: 'Showing any rate or yield figure to companies', def: false, where: 'both' },
  wealth_invite: { t: 'Wealth invitation', d: 'Showing the Aidi wealth side to founders staff mark as eligible', def: false, where: 'both' }
} as const
export type BizFlag = keyof typeof BIZ_FLAGS
export const BIZ_FLAG_KEYS = Object.keys(BIZ_FLAGS) as BizFlag[]
export function bizFlag(cfg: Record<string, unknown> | undefined, flags: Record<string, unknown> | null | undefined, k: BizFlag): boolean {
  const o = flags?.[k]; if (typeof o === 'boolean') return o
  const g = cfg?.[k]; return typeof g === 'boolean' ? g : BIZ_FLAGS[k].def
}
export function bizFlags(cfg: Record<string, unknown> | undefined, flags: Record<string, unknown> | null | undefined) {
  return Object.fromEntries(BIZ_FLAG_KEYS.map((k) => [k, bizFlag(cfg, flags, k)])) as Record<BizFlag, boolean>
}

// Switches that unlock a regulated activity. Turning one on needs a GP-level admin (admin and GP roles) and a
// reference to the approval document (licence, partner agreement or counsel sign-off); who, when and the reference
// are kept in the audit log. Turning one off never needs either.
export const GATED_SWITCHES: Record<string, string> = {
  advice: 'Personal investment plans', managed: 'Managed accounts', savings: 'Savings plans', treasury: 'Treasury', fund_offers: 'Fund interests for outside clients',
  finvry_money: 'Aidi Money for companies', usd_account: 'USD account and payouts', bridge: 'US dollars and USDC (Bridge)', stable: 'Stablecoins (BitGo)',
  busha_rails: 'Naira in and out (Busha)', nomba: 'Naira wallet (Nomba)', bitgo_caas: 'US accounts at BitGo (Crypto-as-a-Service)', busha: 'Crypto trading (Busha)', alpaca: 'Trading (Alpaca)',
  ng_company_track: 'Nigerian company track', naira_conversion: 'Naira conversion for companies'
}

// Fund interests (deal flow) shown to wealth clients: off for outside clients until counsel confirms the offering route.
// The family's own clients (linked to a group entity) are unaffected.
export async function fundOffersOn(clientId: string | null | undefined) {
  if (!clientId) return false
  const c = (await db().query<{ country: 'US' | 'NG'; entity_id: string | null }>('SELECT country, entity_id FROM wm.clients WHERE id = $1', [clientId])).rows[0]
  if (!c) return false
  return !!c.entity_id || !!((await wmSettings())[c.country] as unknown as Record<string, unknown>)?.fund_offers
}
