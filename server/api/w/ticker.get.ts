// The live market strip in the wealth client portal: signed-in wealth clients only (and Aidi admins previewing the
// portal; never a Finvry company's people). Public prices only; nothing about the client.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'wealth_client', 'admin')
  if (!user.roles.includes('wealth_client') && (await currentOrg())?.kind === 'company') throw apiError('forbidden', 'Not available.', 403)
  setResponseHeader(event, 'cache-control', 'private, max-age=10')
  // Nigerian clients also see the dollar-to-naira rate and the CBN rate; staff previewing see everything.
  const id = user.roles.includes('wealth_client') ? await wmClientOfUser(user.userId) : null
  const country = id ? (await db().query<{ country: string }>('SELECT country FROM wm.clients WHERE id = $1', [id])).rows[0]?.country : null
  return marketTicker({ ng: !id || country === 'NG' })
})
