import { orgScopeSql } from '~/server/utils/session'
// The signed-in person, their roles in the current workspace, and every workspace they can switch to.
export default defineEventHandler(async (event) => {
  const s = await requireUser(event)
  const orgs = (await asPlatform(() => db().query<{ id: string; name: string; slug: string; kind: string; plan_code: string; status: string }>(
    `SELECT o.id, o.name, o.slug, o.kind, o.plan_code, o.status FROM core.memberships m JOIN core.organizations o ON o.id = m.organization_id
      WHERE m.user_id = $1 AND m.status = 'active' AND o.status = ANY($2::text[]) ${orgScopeSql(event)} ORDER BY o.name`, [s.userId, LIVE_ORG_STATUSES]))).rows
    // Each workspace's product: Aidi (the client portal, shown as "Aidi" on app.joinaidi.com) or Aidi Business.
    .map((o) => ({ ...o, product: o.kind === 'company' ? 'business' : 'aidi', name: o.kind !== 'company' && (portalHost(event) || bizHost(event)) ? 'Aidi' : o.name }))
  const sup = s.support ? { by: s.support.by, by_name: s.support.byName, can_edit: s.support.canEdit, until: s.support.until } : null
  // Wealth clients: whether Aidi AI is switched on for their country (Wealth → Settings).
  let clientAi: boolean | undefined
  if (s.roles.length && s.roles.every((r) => r === 'wealth_client')) { const cid = await wmClientOfUser(s.userId).catch(() => null); const cc = cid ? (await db().query<{ country: 'US' | 'NG' }>('SELECT country FROM wm.clients WHERE id = $1', [cid]).catch(() => ({ rows: [] }))).rows[0]?.country : null; clientAi = cc ? (await wmSettings().catch(() => null))?.[cc]?.client_ai !== false : false }
  return { client_ai: clientAi, mfa_required: await mfaRequired(event, s), mfa_on: s.support ? true : await mfaOn(s.userId), customers_view: s.platform || await customersViewer(s, event), entity_scoped: !!(event.context.entityScope as string | undefined), support_by: sup?.by ?? null, support: sup, email: s.email, roles: s.roles, platform: s.platform, org: orgs.find((o) => o.id === s.orgId) ?? null, orgs }
})
