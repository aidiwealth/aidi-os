// Money → Payees, and the Nigerian bank list for adding one.
export default defineEventHandler(async (event) => {
  const { c } = await moneyCtx(event)
  return inAidi(async () => {
    const r = await railsFor(c.id)
    const networks = c.country === 'US' ? [] : ((await activeVaults()).map((v) => ({ asset: v.asset, network: v.network })))
    return { country: c.country, payees: await payeesList(c.id), usdt: !!r.usdt, naira: !!r.bushaRails, networks, ready: c.country === 'NG' || !!r.provider, usd: c.country === 'NG' ? await usdOutView(c.id) : null }
  })
})
