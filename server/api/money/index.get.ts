// Finvry money account: the opening steps, or the balances, activity and treasury (server/utils/finvry-money.ts).
export default defineEventHandler(async (event) => {
  await requireRole(event, 'admin', 'gp', 'team')
  const org = (await currentOrg())!
  if (org.kind !== 'company') throw apiError('not_found', 'Not found', 404)
  return inAidi(async () => {
    const c = await moneyClient(org.id)
    if (c?.status === 'active') await bushaCheck(c.id).catch(() => null)
    return moneyView(org.id)
  })
})
