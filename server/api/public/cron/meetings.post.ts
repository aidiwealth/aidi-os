// Every 15 minutes: email meeting reminders at each meeting's chosen notice time, and (from 07:00 UTC, morning in
// Lagos) each task owner's reminder on the day a task falls due.
import { timingSafeEqual } from 'node:crypto'
export default defineEventHandler(async (event) => {
  const secret = useRuntimeConfig().cronSecret
  const given = getRequestHeader(event, 'x-cron-secret') ?? ''
  if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) throw apiError('forbidden', 'Forbidden', 403)
  const due = (await asPlatform(() => db().query<{ id: string; organization_id: string; title: string; starts_at: string; location: string | null; investor: string | null; pipeline_id: string | null }>(
    `SELECT m.id, m.organization_id, m.title, m.starts_at, m.location, d.investor, d.pipeline_id FROM crm.meetings m LEFT JOIN crm.deals d ON d.id = m.deal_id
      WHERE m.reminded_at IS NULL AND m.remind_minutes IS NOT NULL AND m.starts_at > now() AND m.starts_at <= now() + make_interval(mins => m.remind_minutes) LIMIT 500`))).rows
  let sent = 0
  for (const m of due) {
    await asPlatform(() => db().query('UPDATE crm.meetings SET reminded_at = now() WHERE id = $1', [m.id]))
    setOrgContext(m.organization_id)
    const link = brands().finvry.url + (m.pipeline_id ? '/fundraising/pipelines/' + m.pipeline_id : '/fundraising')
    for (const to of await orgNotifyEmails()) { try { await sendMeetingReminder(to, m.title, m.investor, m.starts_at, m.location, link); sent++ } catch (err) { console.error('[meetings] reminder failed', err) } }
  }
  // Managed fundraising meetings: email the client 1 day and 1 hour before.
  const rm = (await asPlatform(() => db().query<{ id: string; title: string; starts_at: string; minutes: number; location: string | null; agenda: string | null; investor: string | null; client: string; email: string | null; day: boolean }>(
    `SELECT m.id, m.title, m.starts_at, m.minutes, m.location, m.agenda, i.name AS investor, c.name AS client, c.email, (m.starts_at > now() + interval '75 minutes') AS day, CASE WHEN i.notify THEN i.email END AS inv_email
       FROM services.raise_meetings m JOIN services.raise_programs p ON p.id = m.program_id JOIN services.clients c ON c.id = p.client_id LEFT JOIN services.raise_investors i ON i.id = m.investor_id
      WHERE m.starts_at > now() AND ((m.reminded_day IS NULL AND m.starts_at <= now() + interval '24 hours' AND m.starts_at > now() + interval '75 minutes') OR (m.reminded_hour IS NULL AND m.starts_at <= now() + interval '75 minutes')) LIMIT 200`))).rows
  for (const m of rm) {
    await asPlatform(() => db().query('UPDATE services.raise_meetings SET ' + (m.day ? 'reminded_day' : 'reminded_hour') + ' = now() WHERE id = $1', [m.id]))
    if (m.email) { try { await emailRaiseMeeting(m.email, m.client, m, m.day ? 'day' : 'hour'); sent++ } catch (err) { console.error('[raise] reminder', err) } }
    if ((m as unknown as { inv_email?: string | null }).inv_email) { try { await emailRaiseMeeting((m as unknown as { inv_email: string }).inv_email, m.client, { ...m, investor: m.client }, m.day ? 'day' : 'hour', true); sent++ } catch (err) { console.error('[raise] investor reminder', err) } }
  }
  // Tasks due today (or yesterday, if that run was missed) and still open: one email to the owner per due date.
  if (new Date().getUTCHours() >= 7) {
    const tk = (await asPlatform(() => db().query<{ id: string; organization_id: string; title: string; notes: string | null; due: string; late: boolean; email: string; name: string | null }>(
      `SELECT t.id, t.organization_id, t.title, t.notes, to_char(t.due_on, 'YYYY-MM-DD') AS due, t.due_on < current_date AS late, u.email, p.full_name AS name
         FROM core.tasks t JOIN core.users u ON u.id = t.assignee_id AND u.status = 'active' LEFT JOIN core.people p ON p.id = u.person_id
        WHERE t.status <> 'done' AND t.due_on BETWEEN current_date - 1 AND current_date AND t.due_reminded_on IS DISTINCT FROM t.due_on LIMIT 500`))).rows
    for (const t of tk) {
      await asPlatform(() => db().query('UPDATE core.tasks SET due_reminded_on = due_on WHERE id = $1', [t.id]))
      setOrgContext(t.organization_id)
      try { await sendTaskDue(t.email, (t.name ?? '').split(' ')[0] || 'there', t); sent++ } catch (err) { console.error('[tasks] due reminder', err) }
    }
  }
  // Money-provider keys (Nomba, Busha, BitGo…) should be rotated every 90 days: a Slack reminder once a day (08:00 UTC)
  // for any connected provider whose rotation date (Wealth settings → Stablecoins) is missing or older.
  const now = new Date()
  if (now.getUTCHours() === 8 && now.getUTCMinutes() < 15) {
    const ready: Record<string, boolean> = { nomba: nombaReady(), busha: bushaReady(), bitgo: bitgoReady(), alpaca: alpacaReady(), bridge: bridgeReady() }
    const orgs = (await asPlatform(() => db().query<{ name: string; k: Record<string, string> | null }>("SELECT name, settings->'wm_keys_rotated' AS k FROM core.organizations WHERE kind <> 'company' AND settings ? 'wm_config'"))).rows
    for (const o of orgs) {
      const late = Object.keys(ready).filter((p) => ready[p] && (!o.k?.[p] || Date.now() - Date.parse(o.k[p]!) > 90 * 86400_000))
      if (late.length) slack('critical.keys', o.name + ': rotate these provider keys (over 90 days or never recorded): ' + late.join(', '), [['Where', 'Wealth settings → Stablecoins → Keys']])
    }
  }
  // Treasury (Finvry money accounts): pay out matured plans and warn staff a week before (in Aidi's workspace).
  let treasury = null
  try { setOrgContext(await aidiOrgId()); treasury = await treasuryRun() } catch (e) { console.error('[cron] treasury', (e as Error).message) }
  // Aidi Business money: scheduled and repeating payments that are due, and monthly statements to accountants.
  let payments = null, statements = null
  try { setOrgContext(await aidiOrgId()); payments = await paymentsRun(); statements = await statementsRun() } catch (e) { console.error('[cron] payments', (e as Error).message) }
  return { due: due.length + rm.length, sent, treasury, payments, statements }
})
