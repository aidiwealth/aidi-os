// The latest QuickBooks pull this person made for a company that was never saved (the page was closed or refreshed
// before "Save figures"), so it can be opened again instead of pulled again. Pulls are kept for two days.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'admin')
  const subject = String(getQuery(event).subject ?? '')
  if (!subject || subject.length > 80) return { pending: null }
  const j = (await db().query<{ result: { period_end: string; period_type: string } & Record<string, unknown>; at: string }>("SELECT result, updated_at AS at FROM core.ai_jobs WHERE kind = 'quickbooks_pull' AND status = 'done' AND created_by = $1 AND result->>'subject' = $2 AND created_at > now() - interval '2 days' ORDER BY created_at DESC LIMIT 1", [user.userId, subject])).rows[0]
  if (!j) return { pending: null }
  const m = subject.match(/^entity:([0-9a-f-]{36})$/)
  if (m) {
    const saved = (await db().query("SELECT 1 FROM financials.statements WHERE entity_id = $1 AND period_type = $2 AND period_end = $3 AND updated_at >= $4", [m[1], j.result.period_type, j.result.period_end, j.at])).rowCount
    if (saved) return { pending: null }
  }
  return { pending: j.result }
})
