// How many open pipeline deals are unscreened, and the progress of a running "Screen all".
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  const st = screenAllStatus(user.orgId!)
  return { unscreened: (await unscreenedDeals()).length, running: st ? { total: st.total, done: st.done, failed: st.failed } : null }
})
