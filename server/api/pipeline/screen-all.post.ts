// "Screen all": screens every open pipeline deal that has never been screened, one at a time in the background. Each
// one counts against the person's hourly screening limit; the run stops when it is used up. One summary goes to Slack.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  if (screenAllStatus(user.orgId!)) throw apiError('busy', 'Screen all is already running. Results appear as each deal finishes.', 409)
  const deals = await unscreenedDeals()
  if (!deals.length) return { ok: true, queued: 0 }
  const st = startScreenAll(event, user, deals)
  await audit({ event, actorUserId: user.userId, action: 'deal.screen_all', objectType: 'organization', objectId: user.orgId ?? undefined, detail: { deals: deals.length } })
  return { ok: true, queued: st.total }
})
