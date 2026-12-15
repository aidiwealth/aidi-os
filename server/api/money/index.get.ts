// Aidi Money: on Aidi Business, the company's opening steps or its balances, activity and treasury; on Aidi, the
// signed-in client's own account (server/utils/finvry-money.ts).
export default defineEventHandler(async (event) => {
  const who = await moneyWho(event, false, false)
  if (who.wealth) return wealthMoneyView(who.c.id)
  return inAidi(async () => {
    if (who.c?.status === 'active') await bushaCheck(who.c.id).catch(() => null)
    return moneyView(who.org.id, who.user.userId)
  })
})
