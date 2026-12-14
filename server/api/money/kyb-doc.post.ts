// Aidi Business: a business verification document for the company's US account (server/utils/caas-kyb.ts).
export default defineEventHandler(async (event) => {
  try {
    const user = await requireRole(event, 'admin', 'gp')
    const org = (await currentOrg())!
    if (org.kind !== 'company') throw apiError('not_found', 'Not found', 404)
    return await inAidi(async () => {
      const c = await moneyClient(org.id)
      if (!c || !(await railsFor(c.id)).caas) throw apiError('invalid', 'Open your money account first.')
      return kybUpload(event, c.id, user.userId)
    })
  } catch (e) { throw customerSafe(e) }
})
