// Finish connecting a brokerage: store the access token (encrypted), the owner (a company or a wealth client), and
// bring its positions into Investments & AUM.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  if (!(await plaidInvestmentsOn())) throw apiError('off', 'Investment accounts are switched off.', 403)
  const b = z.object({ public_token: z.string().min(10).max(300), institution: z.string().max(200).optional(), entity_id: z.string().uuid().nullable().optional(), wm_client_id: z.string().uuid().nullable().optional() }).safeParse(await readBody(event))
  if (!b.success || (!b.data.entity_id && !b.data.wm_client_id)) throw apiError('invalid', 'Choose who owns this brokerage account.')
  if (b.data.entity_id) {
    const t = (await db().query<{ hidden: boolean }>('SELECT hidden FROM core.entities WHERE id = $1', [b.data.entity_id])).rows[0]
    const scope = String(event.context.entityScope ?? '').split(',').filter(Boolean)
    if (!t || (scope.length && !scope.includes(b.data.entity_id))) throw apiError('invalid', 'Choose one of your companies.')
    if (t.hidden && !user.roles.includes('admin')) throw apiError('forbidden', 'You do not have access to this.', 403)
    if ((await currentOrg())?.kind === 'company' && !(await custEntities()).some((e) => e.id === b.data.entity_id)) throw apiError('invalid', 'Choose one of your companies.')
  }
  if (b.data.wm_client_id && !(await db().query('SELECT 1 FROM wm.clients WHERE id = $1', [b.data.wm_client_id])).rowCount) throw apiError('invalid', 'Choose a wealth client.')
  // A company that is the family's own account at Aidi Wealth (the house client is joined to it): the connection belongs
  // to that client too, so its holdings sit with the client's (Main Fund), under one owner.
  if (b.data.entity_id && !b.data.wm_client_id) b.data.wm_client_id = (await db().query<{ id: string }>('SELECT id FROM wm.clients WHERE house AND entity_id = $1 LIMIT 1', [b.data.entity_id])).rows[0]?.id ?? null
  const r = await plaid<{ access_token: string; item_id: string }>('/item/public_token/exchange', { public_token: b.data.public_token })
  const id = (await db().query<{ id: string }>('INSERT INTO wealth.brokerage_links (item_id, access_token_enc, institution, entity_id, wm_client_id, created_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (item_id) DO UPDATE SET access_token_enc = EXCLUDED.access_token_enc, status = \'active\', error = NULL RETURNING id',
    [r.item_id, encryptText(r.access_token), b.data.institution ?? null, b.data.entity_id ?? null, b.data.wm_client_id ?? null, user.userId])).rows[0]!.id
  let positions = 0, note: string | null = null
  try { positions = await syncBrokerage(id) } catch (e) { note = 'Connected. Positions will load once the brokerage is ready (' + (e as Error).message + ').' }
  await audit({ event, actorUserId: user.userId, action: 'wealth.brokerage_connect', objectType: 'brokerage_link', objectId: id })
  return { ok: true, positions, note }
})
