// Aidi client (business): a business verification document for its US account (server/utils/caas-kyb.ts).
export default defineEventHandler(async (event) => {
  try {
    const user = await requireRole(event, 'wealth_client')
    const id = await wmClientOfUser(user.userId)
    if (!id) throw apiError('not_found', 'Not found', 404)
    if (!(await railsFor(id)).caas) throw apiError('off', 'Your US account is not switched on.', 400)
    return await kybUpload(event, id, user.userId)
  } catch (e) { throw customerSafe(e) }
})
