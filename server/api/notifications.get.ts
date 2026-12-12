// Counts for the sidebar: what's new since you last opened each page (team: inbox and requests; founders: services and NDAs).
export default defineEventHandler(async (event): Promise<Record<string, number>> => {
  const user = await requireUser(event)
  const org = await currentOrg()
  if (!org) return {}
  // Wealth clients see only their own portal: no team counts (notices, secondaries, services) in their menu or tab title.
  if (user.roles.length && user.roles.every((r) => r === 'wealth_client')) return {}
  const seen = async (area: string) => (await asPlatform(() => db().query<{ s: string }>("SELECT coalesce((SELECT seen_at FROM core.seen WHERE user_id = $1 AND organization_id = $2 AND area = $3), now() - interval '14 days')::text AS s", [user.userId, org.id, area]))).rows[0]!.s
  const out: Record<string, number> = {}
  try {
    if (org.kind === 'company') {
      const c = await clientForWorkspace(org.id).catch(() => null)
      if (c) await asPlatform(async () => {
        const since = await seen('client')
        const r = (await db().query<{ msgs: number; ev: number }>(`SELECT (SELECT count(*)::int FROM services.messages WHERE client_id = $1 AND from_team AND read_by_client IS NULL) AS msgs,
            (SELECT count(*)::int FROM services.job_events e JOIN services.jobs j ON j.id = e.job_id WHERE j.client_id = $1 AND e.visible_to_client AND e.kind <> 'client_document' AND e.kind <> 'client_message' AND e.created_at > $2) AS ev`, [c.id, since])).rows[0]!
        if (r.msgs + r.ev) out['/client'] = r.msgs + r.ev
        if (r.msgs) out['/client/messages'] = r.msgs
      })
      const s2 = await seen('fundraising')
      const n = (await db().query<{ n: number }>('SELECT count(*)::int AS n FROM fundraise.nda_signatures WHERE signed_at > $1', [s2]).catch(() => ({ rows: [{ n: 0 }] }))).rows[0]!.n
      if (n) out['/fundraising'] = n
    }
    // Pitches: new ones received since you last opened Pitches (spam left out).
    if (org.kind !== 'company' && user.roles.some((r) => ['admin', 'gp', 'gp2', 'team'].includes(r))) {
      const since = await seen('pitches')
      const pn = (await db().query<{ n: number }>("SELECT count(*)::int AS n FROM deals.pitches WHERE received_at > $1 AND status <> 'spam'", [since]).catch(() => ({ rows: [{ n: 0 }] }))).rows[0]!.n
      if (pn) out['/deals'] = pn
    }
    // Tasks: mine that are due today or late.
    if (org.kind !== 'company') { const tn = (await db().query<{ n: number }>("SELECT count(*)::int AS n FROM core.tasks WHERE assignee_id = $1 AND status <> 'done' AND due_on <= current_date", [user.userId]).catch(() => ({ rows: [{ n: 0 }] }))).rows[0]!.n; if (tn) out['/tasks'] = tn }
    if (org.kind !== 'company') { const nn = (await db().query<{ n: number }>("SELECT count(*)::int AS n FROM inbox.notices WHERE status = 'new'").catch(() => ({ rows: [{ n: 0 }] }))).rows[0]!.n; if (nn) out['/notices'] = nn }
    if (org.kind !== 'company') { const sc = (await db().query<{ n: number }>("SELECT ((SELECT count(*) FROM wm.secondaries WHERE status = 'new') + (SELECT count(*) FROM wm.secondary_interest WHERE status = 'interested'))::int AS n").catch(() => ({ rows: [{ n: 0 }] }))).rows[0]!.n; if (sc) out['/secondaries'] = sc }
    if (org.kind !== 'company' && (org.settings.services_operator === true || org.settings.services_operator === 'true')) {
      const r = (await db().query<{ inbox: number }>("SELECT count(DISTINCT m.thread_id)::int AS inbox FROM services.messages m JOIN services.threads t ON t.id = m.thread_id WHERE NOT m.from_team AND m.read_by_team IS NULL AND t.status = 'open'")).rows[0]!
      if (r.inbox) out['/services/inbox'] = r.inbox
      const since = await seen('jobs')
      const j = (await db().query<{ n: number }>('SELECT count(*)::int AS n FROM services.jobs WHERE created_at > $1', [since])).rows[0]!.n
      if (j) out['/services'] = j
    }
  } catch (err) { console.error('[notifications]', err) }
  // Count only pages this person can open (a GP2 never sees notices or secondaries it has no access to, and the tab
  // title adds up only what it can act on).
  const usable = await usableModules(user.roles, event)
  for (const k of Object.keys(out)) {
    const owners = MODULES.filter((m) => [m.to, ...m.pages].some((pg) => pg && (k === pg || k.startsWith(pg + '/'))))
    if (owners.length && !owners.some((m) => usable.has(m.code))) delete out[k]
  }
  return out
})
