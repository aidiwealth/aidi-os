// Wealth client: connect a brokerage they hold elsewhere (Schwab, Fidelity, Robinhood…) through Plaid, read-only, to
// their own record; sign in again to one that needs it; refresh one. Its positions then show in their holdings and on
// the Accounts page, and staff see the same connection. Staff connect for a client from the client page instead.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'wealth_client')
  const id = await wmClientOfUser(user.userId)
  if (!id) throw apiError('not_found', 'Not found', 404)
  if (!plaidOn() || !(await plaidInvestmentsOn())) throw apiError('off', 'Connecting a brokerage is not available on your account yet.', 403)
  const b = z.object({ action: z.enum(['token', 'exchange', 'sync']), link: z.string().uuid().optional(), public_token: z.string().min(10).max(300).optional(), institution: z.string().max(200).optional() }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Invalid request.')
  const own = (await db().query<{ entity_id: string | null; house: boolean }>('SELECT entity_id, house FROM wm.clients WHERE id = $1', [id])).rows[0]
  // A connection this client may use: one on their record (or, for the family's own account, its company's).
  const mine = async (link: string) => (await db().query<{ access_token_enc: string }>('SELECT access_token_enc FROM wealth.brokerage_links WHERE id = $1 AND (wm_client_id = $2 OR ($4 AND $3::uuid IS NOT NULL AND entity_id = $3))', [link, id, own?.entity_id ?? null, !!own?.house])).rows[0]
  // The OAuth return comes back to the address the client is on (app.joinaidi.com or the Aidi OS address); both must
  // be registered in the Plaid dashboard.
  const conf = String(useRuntimeConfig().plaidRedirectUri ?? '')
  const redirect = conf ? getRequestURL(event).origin + new URL(conf).pathname : ''
  const base = { client_name: 'Aidi', user: { client_user_id: user.userId }, country_codes: ['US'], language: 'en', webhook: getRequestURL(event).origin + '/api/public/webhooks/plaid', ...(redirect ? { redirect_uri: redirect } : {}) }
  if (b.data.action === 'token') {
    if (b.data.link) { const l = await mine(b.data.link); if (!l) throw apiError('not_found', 'Not found', 404); return { link_token: (await plaid<{ link_token: string }>('/link/token/create', { ...base, access_token: decryptText(l.access_token_enc) })).link_token, update: true } }
    return { link_token: (await plaid<{ link_token: string }>('/link/token/create', { ...base, products: ['investments'] })).link_token }
  }
  if (b.data.action === 'sync') {
    if (!b.data.link || !(await mine(b.data.link))) throw apiError('not_found', 'Not found', 404)
    try { return { ok: true, positions: await asPlatform(() => syncBrokerage(b.data.link!)) } } catch (e) { throw apiError('plaid', 'The brokerage did not answer: ' + (e as Error).message, 502) }
  }
  if (!b.data.public_token) throw apiError('invalid', 'Invalid request.')
  const r = await plaid<{ access_token: string; item_id: string }>('/item/public_token/exchange', { public_token: b.data.public_token })
  const link = (await db().query<{ id: string }>("INSERT INTO wealth.brokerage_links (item_id, access_token_enc, institution, entity_id, wm_client_id, created_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (item_id) DO UPDATE SET access_token_enc = EXCLUDED.access_token_enc, status = 'active', error = NULL RETURNING id",
    [r.item_id, encryptText(r.access_token), b.data.institution ?? null, own?.entity_id ?? null, id, user.userId])).rows[0]!.id
  let positions = 0, note: string | null = null
  try { positions = await asPlatform(() => syncBrokerage(link)) } catch (e) { note = 'Connected. Balances appear once the brokerage is ready (' + (e as Error).message + ').' }
  await audit({ event, actorUserId: user.userId, action: 'wm.brokerage_connect', objectType: 'brokerage_link', objectId: link, detail: { client: id } })
  return { ok: true, positions, note }
})
