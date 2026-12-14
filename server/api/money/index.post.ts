import type { H3Event } from 'h3'
// Finvry money account actions. Opening, Bridge checks and treasury are handled here; balance actions (receive, send,
// convert, naira in and out, US dollars) are the same as a wealth client's (wm-invest.ts), for the company's account.
const MOVE = /^(stable_|bridge_|caas_|nomba_|wallet_)/
// Errors a company sees never name a money provider.
export default defineEventHandler(async (event) => { try { return await run(event) } catch (e) { throw customerSafe(e) } })
async function run(event: H3Event) {
  const user = await requireRole(event, 'admin', 'gp')
  const org = (await currentOrg())!
  if (org.kind !== 'company') throw apiError('not_found', 'Not found', 404)
  const b = await readBody<Record<string, any>>(event)
  const a = String(b?.action ?? '')
  if (a === 'open') {
    const email = (await asPlatform(() => db().query<{ email: string }>('SELECT email FROM core.users WHERE id = $1', [user.userId]))).rows[0]?.email ?? null
    await audit({ event, actorUserId: user.userId, action: 'money.open', objectType: 'organization', objectId: org.id })
    return moneyOpen(event, org.id, { userId: user.userId, email })
  }
  return inAidi(async () => {
    const c = await moneyClient(org.id)
    if (!c) throw apiError('invalid', 'Open your money account first.')
    if (a === 'bridge_refresh') { await bridgeRefresh(c.id); return moneyView(org.id) }
    if (c.status !== 'active') throw apiError('invalid', 'Your money account is not open yet.', 400)
    const sub = (await asPlatform(() => db().query<{ status: string }>("SELECT status FROM wallet.subscriptions WHERE organization_id = $1 AND code = 'money_account' AND status <> 'cancelled' LIMIT 1", [org.id]))).rows[0]
    if (sub?.status === 'suspended') throw apiError('suspended', 'Your money account is paused until the monthly fee is paid. Top up your wallet in Billing.', 402)
    if (a === 'treasury_start') {
      const out = await treasuryStart(c.id, c.country, Number(b.months), Number(b.amount), String(b.source ?? ''), user.userId)
      await audit({ event, actorUserId: user.userId, action: 'money.treasury_start', objectType: 'wm_client', objectId: c.id, detail: { months: Number(b.months), amount: Number(b.amount) } })
      return { ok: true, ...out }
    }
    if (a === 'treasury_end') {
      const out = await treasuryClose(String(b.plan_id ?? ''), c.id, true)
      await audit({ event, actorUserId: user.userId, action: 'money.treasury_end', objectType: 'wm_client', objectId: c.id, detail: out })
      return { ok: true, ...out }
    }
    if (!MOVE.test(a)) throw apiError('invalid', 'Unknown action.')
    return investAct(event, c.id, user)
  })
}
