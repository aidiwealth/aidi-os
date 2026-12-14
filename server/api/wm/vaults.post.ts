// Admins: add, change or switch off a stablecoin vault ({ id?, asset, network, coin, wallet_id, wallet_type, decimals,
// rotate_each_deposit, active }), or record that a provider's keys were rotated ({ rotated: 'bitgo' }).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin')
  const body = await readBody(event)
  if (body && typeof body.rotated === 'string') {
    const p = z.enum(['nomba', 'busha', 'bitgo', 'alpaca', 'bridge', 'plaid']).safeParse(body.rotated)
    if (!p.success) throw apiError('invalid', 'Unknown provider.')
    await db().query("UPDATE core.organizations SET settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{wm_keys_rotated}', coalesce(settings->'wm_keys_rotated', '{}'::jsonb) || jsonb_build_object($1::text, now()::date::text)) WHERE id = core.current_org()", [p.data])
    await audit({ event, actorUserId: user.userId, action: 'wm.keys_rotated', objectType: 'organization', detail: { provider: p.data } })
    return { ok: true }
  }
  const b = z.object({ id: z.string().uuid().optional(), asset: z.enum(['USDT', 'USDC']), network: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,20}$/), coin: z.string().trim().min(2).max(40), wallet_id: z.string().trim().min(8).max(80),
    wallet_type: z.enum(['custody-multisig', 'custody-mpc']), decimals: z.number().int().min(0).max(18).default(6), rotate_each_deposit: z.boolean().default(false), active: z.boolean().default(true), busha_network: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,12}$/).nullable().optional().or(z.literal('').transform(() => null)) }).safeParse(body)
  if (!b.success) throw apiError('invalid', 'Check the vault details.')
  const d = b.data
  if (d.id) await db().query('UPDATE wm.crypto_vaults SET asset = $2, network = $3, coin = $4, wallet_id = $5, wallet_type = $6, decimals = $7, rotate_each_deposit = $8, active = $9, busha_network = $10 WHERE id = $1', [d.id, d.asset, d.network, d.coin, d.wallet_id, d.wallet_type, d.decimals, d.rotate_each_deposit, d.active, d.busha_network ?? null])
  else await db().query('INSERT INTO wm.crypto_vaults (asset, network, coin, wallet_id, wallet_type, decimals, rotate_each_deposit, active, busha_network) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (organization_id, asset, network) DO UPDATE SET coin = EXCLUDED.coin, wallet_id = EXCLUDED.wallet_id, wallet_type = EXCLUDED.wallet_type, decimals = EXCLUDED.decimals, rotate_each_deposit = EXCLUDED.rotate_each_deposit, active = EXCLUDED.active, busha_network = EXCLUDED.busha_network', [d.asset, d.network, d.coin, d.wallet_id, d.wallet_type, d.decimals, d.rotate_each_deposit, d.active, d.busha_network ?? null])
  await audit({ event, actorUserId: user.userId, action: 'wm.vault', objectType: 'organization', detail: d })
  return { ok: true }
})
