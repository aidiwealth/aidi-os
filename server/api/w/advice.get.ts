// Wealth client portal: the trades our team proposes for this client's accounts, while advice is switched on for the
// client's country (Wealth management → Settings). Read-only here: the team approves and places them. No broker or
// vendor names, just the trade and why.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'wealth_client', 'admin')
  const q = String(getQuery(event).client ?? '')
  const client = user.roles.includes('admin') && /^[0-9a-f-]{36}$/.test(q) ? q : await wmClientOfUser(user.userId)
  if (!client) throw apiError('not_found', 'Your wealth account is not set up yet.', 404)
  if (!(await enabledModules()).has('public_markets') || !(await clientAdviceOn(client))) return { on: false, trades: [] }
  const trades = (await db().query<{ id: string; account: string; symbol: string; name: string | null; side: string; qty: string; limit_price: string | null; notional: string; reason: string; status: string; created_at: string; expires_at: string }>(
    `SELECT p.id, a.name AS account, p.symbol, i.name, p.side, p.qty::text, p.limit_price::text, p.notional::text, p.reason, p.status, p.created_at, p.expires_at
       FROM markets.proposals p JOIN markets.accounts a ON a.id = p.account_id LEFT JOIN markets.instruments i ON i.symbol = p.symbol
      WHERE a.wm_client_id = $1 AND a.owner_type = 'client' AND p.created_at > now() - interval '60 days' AND p.status IN ('waiting', 'ticket', 'filled')
      ORDER BY p.created_at DESC LIMIT 50`, [client])).rows
  const STATUS: Record<string, string> = { waiting: 'Proposed', ticket: 'Approved, being placed', filled: 'Done' }
  return { on: true, trades: trades.map((t) => ({ id: t.id, account: t.account, symbol: t.symbol, name: t.name, side: t.side, qty: Number(t.qty), limit_price: t.limit_price == null ? null : Number(t.limit_price), amount: Number(t.notional), reason: t.reason, status: STATUS[t.status] ?? t.status, date: t.created_at.slice(0, 10) })) }
})
