// Admins: the BitGo vaults for stablecoins (one per asset and network), with live balances, and the key-rotation dates.
export default defineEventHandler(async (event) => {
  await requireRole(event, 'admin')
  const vaults = (await db().query<Vault & { active: boolean }>('SELECT id, asset, network, coin, wallet_id, wallet_type, decimals, rotate_each_deposit, active, busha_network, busha_inbound FROM wm.crypto_vaults ORDER BY asset, network')).rows
  const out = []
  for (const v of vaults) {
    let balance: number | null = null, error: string | null = null
    if (bitgoReady() && v.active) { try { balance = (await bitgoWallet(v)).balance } catch (e) { error = (e as Error).message } }
    // What clients are owed on this asset (all networks), to compare with what the vaults and Busha hold.
    const owed = Number((await db().query<{ n: string }>("SELECT coalesce(sum(CASE WHEN kind IN ('withdrawal','fee') THEN -amount ELSE amount END), 0)::text AS n FROM wm.wallet_txns WHERE currency = $1 AND status = 'confirmed'", [v.asset])).rows[0]?.n ?? 0)
    out.push({ ...v, balance, error, owed })
  }
  const s = ((await currentOrg())?.settings ?? {}) as Record<string, unknown>
  return { vaults: out, bitgo: { ready: bitgoReady(), prod: bitgoProd(), webhook: brands().aidi.url + '/api/public/webhooks/bitgo' }, busha: bushaReady(), keys: (s.wm_keys_rotated ?? {}) as Record<string, string> }
})
