// The company and its money account for the Money pages (company admins, GPs and team can view; admins and GPs act).
import type { H3Event } from 'h3'
export async function moneyCtx(event: H3Event, act = false) {
  const user = act ? await requireRole(event, 'admin', 'gp') : await requireRole(event, 'admin', 'gp', 'team')
  const org = (await currentOrg())!
  if (org.kind !== 'company') throw apiError('not_found', 'Not found', 404)
  const c = await inAidi(() => moneyClient(org.id))
  if (!c || c.status !== 'active') throw apiError('invalid', 'Your money account is not open yet.', 400)
  return { user, org, c }
}
// Other admins and GPs in the company who could approve a payment.
export async function approversFor(orgId: string, userId: string): Promise<number> {
  return Number((await asPlatform(() => db().query<{ n: string }>("SELECT count(DISTINCT user_id)::text AS n FROM core.user_roles WHERE organization_id = $1 AND role_code IN ('admin', 'gp') AND user_id <> $2", [orgId, userId]))).rows[0]?.n ?? 0)
}
// Account details for the letter and the Overview: the company's US account number or its coin addresses.
export async function accountDetails(clientId: string, country: 'US' | 'NG') {
  const out: { label: string; value: string }[] = []
  if (country === 'US') {
    const r = await railsFor(clientId)
    const dep = (r.provider === 'bitgo' ? (await caasView(clientId)).deposit : r.provider === 'bridge' ? (await bridgeView(clientId)).deposit : null) as Record<string, string> | null
    if (dep?.beneficiary) out.push({ label: 'Account name', value: dep.beneficiary })
    if (dep?.bank_name) out.push({ label: 'Bank', value: dep.bank_name })
    if (dep?.routing) out.push({ label: 'Routing number', value: dep.routing })
    if (dep?.account) out.push({ label: 'Account number', value: dep.account })
  }
  const v = await stableView(clientId).catch(() => null)
  for (const n of (v?.networks ?? []) as { asset: string; network: string; address: string | null }[]) if (n.address) out.push({ label: n.asset + ' (' + n.network + ')', value: n.address })
  return out
}
