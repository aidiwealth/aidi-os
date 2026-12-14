// The sign-up (/aidi) asks for accreditation where Wealth → Settings says so: the thresholds for each country.
export default defineEventHandler(async () => {
  setOrgContext(await aidiOrgId())
  return asPlatform(async () => {
    const cfg = await wmSettings()
    const pick = (c: 'US' | 'NG') => { const r = accredRules(c, cfg[c]); return { ask: r.ask, enforce: r.enforce, assets: r.assets, income: r.income, joint: r.joint, house_min: r.house_min, currency: r.currency } }
    return { US: pick('US'), NG: pick('NG') }
  })
})
