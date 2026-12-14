// Money → Overview and Transactions: the balance, its last 90 days, transactions (with filters) and payments waiting.
export default defineEventHandler(async (event) => {
  const { user, org, c, wealth } = await moneyCtx(event)
  const q = getQuery(event)
  return inAidi(async () => {
    const balance = await moneyBalance(c.id)
    const [items, summary, settings] = await Promise.all([
      moneyActivity(c.id, user.userId, { filter: String(q.filter ?? 'all'), q: String(q.q ?? ''), limit: Number(q.limit ?? 60) }),
      moneySummary(c.id, balance),
      db().query<{ approve_over: string; statements_to: string | null }>('SELECT approve_over, statements_to FROM wm.clients WHERE id = $1', [c.id])
    ])
    const s = settings.rows[0]!
    return { country: c.country, balance, items, summary, company: !wealth, approve_over: wealth ? 0 : Number(s.approve_over), statements_to: s.statements_to, approvers: wealth ? 0 : await approversFor(org.id, user.userId), can_act: wealth || user.roles.includes('admin') || user.roles.includes('gp'), is_admin: wealth || user.roles.includes('admin'), me: user.userId }
  })
})
