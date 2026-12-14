// Wealth client: investing (Alpaca, US), wallet, stablecoins, naira and US dollars, and savings plans
// (server/utils/wm-invest.ts). Client-initiated only: Aidi does not recommend investments.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'wealth_client')
  const id = await wmClientOfUser(user.userId)
  if (!id) throw apiError('not_found', 'Not found', 404)
  try { return await investAct(event, id, user) } catch (e) { throw customerSafe(e) }
})
