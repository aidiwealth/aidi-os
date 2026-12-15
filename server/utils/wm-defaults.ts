// Defaults: everything that needs a licence is off. Subscription fees follow the low end of premium wealth-tech
// subscriptions (US $49/month; Nigeria ₦25,000/month). Advisory fee 1% stepping down to 0.5% as assets grow.
export function wmDefaults() {
  return {
    US: { accred_ask: false, accred_enforce: false, accred_assets: 1_000_000, accred_income: 200_000, accred_joint: 300_000, house_min: 250_000, accred_months: 12, advice: false, managed: false, advisor: true, self_directed: false, savings: false, alpaca: false, busha: false, nomba: false, client_ai: true, plaid: true, savings_provider: 'manual', savings_vendor: '', savings_rate: 0, subscription: 49, currency: 'USD', usd_account: true, money_default: 'bitgo' as const, naira_default: 'busha' as const, usd_payouts: false, juicyway: false, usd_payout_default: 'bridge' as const, mpr: null as number | null, mpr_as_of: null as string | null },
    NG: { accred_ask: false, accred_enforce: false, accred_assets: 100_000_000, accred_income: 0, accred_joint: 0, house_min: 250_000_000, accred_months: 12, advice: false, managed: false, advisor: true, self_directed: false, savings: false, alpaca: false, busha: false, nomba: false, client_ai: true, plaid: false, savings_provider: 'manual', savings_vendor: 'Cowrywise (Sprout)', savings_rate: 0, subscription: 25000, currency: 'NGN', usd_account: true, money_default: 'bitgo' as const, naira_default: 'busha' as const, usd_payouts: false, juicyway: false, usd_payout_default: 'bridge' as const, mpr: null as number | null, mpr_as_of: null as string | null },
    advisory_tiers: [{ upto: 1_000_000, pct: 1 }, { upto: 5_000_000, pct: 0.75 }, { upto: null, pct: 0.5 }],
    gold_usd_oz: null as number | null, silver_usd_oz: null as number | null, spot_as_of: null as string | null }
}
