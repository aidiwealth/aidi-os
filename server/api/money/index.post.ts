import type { H3Event } from 'h3'
// Finvry money account actions. Opening, Bridge checks and treasury are handled here; balance actions (receive, send,
// convert, naira in and out, US dollars) are the same as a wealth client's (wm-invest.ts), for the company's account.
const MOVE = /^(stable_|bridge_|caas_|nomba_|wallet_)/
// Errors a company sees never name a money provider.
export default defineEventHandler(async (event) => { try { return await run(event) } catch (e) { throw customerSafe(e) } })
async function run(event: H3Event) {
  const who = await moneyWho(event, true, false)
  const { user, org } = who
  const b = await readBody<Record<string, any>>(event)
  const a = String(b?.action ?? '')
  // An Aidi client's own account: payees, payments, statements and the same balance actions; no opening or treasury here.
  if (who.wealth) return inAidi(() => common(event, who.c, user, b, a, true))
  if (a === 'open') {
    const email = (await asPlatform(() => db().query<{ email: string }>('SELECT email FROM core.users WHERE id = $1', [user.userId]))).rows[0]?.email ?? null
    await audit({ event, actorUserId: user.userId, action: 'money.open', objectType: 'organization', objectId: org.id })
    return moneyOpen(event, org.id, { userId: user.userId, email })
  }
  return inAidi(async () => {
    const c = await moneyClient(org.id)
    if (!c) throw apiError('invalid', 'Open your money account first.')
    if (a === 'bridge_refresh') { await bridgeRefresh(c.id); return moneyView(org.id) }
    // Business verification with the default US custodian happens before Aidi's review, so it runs before the open check.
    if (a.startsWith('kyb_')) {
      if (!(await railsFor(c.id)).caas) throw apiError('off', 'This is not available for your account.', 400)
      return kybAct(event, c.id, user.userId, b)
    }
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
    return common(event, c, user, b, a, false)
  })
}

// Payees, payments, settings and balance actions, the same for a company and an Aidi client (server/utils/biz-money.ts).
async function common(event: H3Event, c: { id: string; country: 'US' | 'NG' }, user: { userId: string; roles: string[] }, b: Record<string, any>, a: string, wealth: boolean) {
  // Payees, payments and settings for the Money pages (server/utils/biz-money.ts).
  const t = (k: string, n = 200) => String(b?.[k] ?? '').trim().slice(0, n)
  if (a === 'payee_add') {
    if (!(await mfaRow(user.userId))?.enabled_at) throw apiError('mfa_required', 'Turn on two-step verification (an authenticator app) in your account first. It protects where your money can go.', 400)
    if (!(await verifySecondFactor(user.userId, t('code', 20)))) throw apiError('invalid', 'That authenticator code is not right.')
    const hold = Number(((await railsFor(c.id)).cfg as { stable_hold_hours?: number }).stable_hold_hours ?? 48)
    const out = await payeeAdd(c.id, { name: t('name', 120), email: t('email'), method: t('method', 6) as never, bank: t('bank', 80), routing: t('routing', 12), account: t('account', 20), type: t('type', 10) === 'savings' ? 'savings' : 'checking', street: t('street', 120), city: t('city', 60), state: t('state', 30), zip: t('zip', 12), network: t('network', 20), address: t('address', 120), bank_code: t('bank_code', 12) }, user.userId, hold)
    await audit({ event, actorUserId: user.userId, action: 'money.payee_add', objectType: 'wm_client', objectId: c.id, detail: { method: t('method', 6) } })
    return { ok: true, ...out }
  }
  // Nigeria: one-time verification with the US payout partner (Bridge), started and checked from Payees.
  if (a === 'usd_out_start') { await audit({ event, actorUserId: user.userId, action: 'money.usd_out_start', objectType: 'wm_client', objectId: c.id }); return { ok: true, usd: await usdOutStart(c.id) } }
  if (a === 'payee_remove') { await audit({ event, actorUserId: user.userId, action: 'money.payee_remove', objectType: 'wm_client', objectId: c.id }); return payeeRemove(c.id, t('payee_id', 40)) }
  if (a === 'pay') {
    const out = await paymentCreate(c.id, { payee_id: t('payee_id', 40), amount: Number(b.amount), send_on: t('send_on', 10), repeat: t('repeat', 10), memo: t('memo', 140), asset: t('asset', 5) }, user.userId)
    await audit({ event, actorUserId: user.userId, action: 'money.pay', objectType: 'wm_client', objectId: c.id, detail: { amount: Number(b.amount), status: (out as { status?: string }).status } })
    return { ok: true, ...out }
  }
  if (a === 'pay_approve' || a === 'pay_decline' || a === 'pay_cancel') {
    const out = await paymentDecide(c.id, t('payment_id', 40), user.userId, a.slice(4) as 'approve' | 'decline' | 'cancel')
    await audit({ event, actorUserId: user.userId, action: 'money.' + a, objectType: 'wm_client', objectId: c.id, detail: { payment: t('payment_id', 40) } })
    return { ok: true, ...out }
  }
  if (a === 'money_settings') {
    if (!wealth && !user.roles.includes('admin')) throw apiError('forbidden', 'Only an admin can change these settings.', 403)
    // Either setting on its own: the second-approval limit, or the accountant's email for monthly statements.
    if (b.approve_over !== undefined && !wealth) {
      const over = Number(b.approve_over)
      if (!(over >= 0) || over > 1e9) throw apiError('invalid', 'Enter an amount (0 means no second approval).')
      await db().query('UPDATE wm.clients SET approve_over = $2 WHERE id = $1', [c.id, over])
    }
    if (b.statements_to !== undefined) {
      const to = t('statements_to')
      if (to && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw apiError('invalid', 'Check the email address.')
      await db().query('UPDATE wm.clients SET statements_to = $2 WHERE id = $1', [c.id, to || null])
    }
    await audit({ event, actorUserId: user.userId, action: 'money.settings', objectType: 'wm_client', objectId: c.id, detail: { approve_over: b.approve_over ?? null, statements_to: b.statements_to === undefined ? null : !!b.statements_to } })
    return { ok: true }
  }
  if (a.startsWith('kyb_') || MOVE.test(a)) return investAct(event, c.id, user)
  throw apiError('invalid', 'Unknown action.')
}
