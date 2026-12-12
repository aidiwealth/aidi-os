// BitGo transfer events. Never trusted as sent: the transfer is re-read from BitGo with Aidi's token, then a confirmed
// deposit to a client's address credits their wallet once, and a withdrawal's outcome settles it.
export default defineEventHandler(async (event) => {
  const raw = (await readRawBody(event, 'utf8')) ?? ''
  let body: any = {}
  try { body = raw ? JSON.parse(raw) : {} } catch { return { ok: false } }
  const sig = bitgoSignatureOk(raw, getRequestHeader(event, 'x-signature-sha256') ?? '')
  await asPlatform(() => db().query('INSERT INTO wm.provider_events (provider, event, reference, payload, verified) VALUES ($1,$2,$3,$4,$5)', ['bitgo', body?.type ?? null, body?.transfer ?? body?.hash ?? null, raw || '{}', sig !== false]))
  if (sig === false) { slack('critical.webhook', 'BitGo event with a bad signature ignored'); return { ok: false } }
  if (body?.type !== 'transfer' || !body.transfer || !body.wallet || !body.coin) return { ok: true }
  const vault = (await asPlatform(() => db().query<Vault & { organization_id: string }>('SELECT id, organization_id, asset, network, coin, wallet_id, wallet_type, decimals, rotate_each_deposit FROM wm.crypto_vaults WHERE wallet_id = $1', [String(body.wallet)]))).rows[0]
  if (!vault) return { ok: true }
  const t = await bitgoTransfer(vault.coin, vault.wallet_id, String(body.transfer))
  const unit = (v: string | number) => Number(v ?? 0) / 10 ** vault.decimals
  if (t.type === 'receive' && t.state === 'confirmed') {
    for (const e of (t.entries ?? []) as { address?: string; valueString?: string; value?: number }[]) {
      const amt = unit(e.valueString ?? e.value ?? 0)
      if (!e.address || !(amt > 0)) continue
      const who = (await asPlatform(() => db().query<{ client_id: string }>('SELECT client_id FROM wm.crypto_addresses WHERE address = $1 AND vault_id = $2', [e.address, vault.id]))).rows[0]
      if (!who) continue
      const r = await asPlatform(() => db().query("INSERT INTO wm.wallet_txns (organization_id, client_id, currency, kind, amount, status, reference, source, detail) VALUES ($1,$2,$3,'deposit',$4,'confirmed',$5,'bitgo',$6) ON CONFLICT (reference) DO NOTHING",
        [vault.organization_id, who.client_id, vault.asset, amt, 'bitgo:' + t.id + ':' + e.address, JSON.stringify({ network: vault.network, txid: t.txid ?? null, address: e.address })]))
      if (r.rowCount) {
        wmAlert(who.client_id, 'received ' + amt.toLocaleString('en-US') + ' ' + vault.asset + ' (' + vault.network + ')')
        // A fresh deposit address after each deposit, where switched on for this network.
        if (vault.rotate_each_deposit) await asPlatform(async () => {
          const addr = await bitgoNewAddress(vault, 'wm:' + who.client_id).catch(() => null)
          if (addr) { await db().query('UPDATE wm.crypto_addresses SET current = false WHERE client_id = $1 AND vault_id = $2', [who.client_id, vault.id]); await db().query('INSERT INTO wm.crypto_addresses (organization_id, client_id, vault_id, address) VALUES ($1,$2,$3,$4)', [vault.organization_id, who.client_id, vault.id, addr]) }
        })
      }
    }
    return { ok: true }
  }
  if (t.type === 'send' && ['confirmed', 'failed', 'rejected', 'removed'].includes(t.state)) {
    const seq = String(t.sequenceId ?? '')
    const txnId = /^aw[0-9a-f]{32}$/.test(seq) ? seq.slice(2).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') : null
    const ok = t.state === 'confirmed'
    const r = await asPlatform(() => db().query<{ client_id: string; amount: string; currency: string }>(
      `UPDATE wm.wallet_txns SET status = $3, detail = jsonb_set(detail, '{bitgo}', coalesce(detail->'bitgo', '{}'::jsonb) || jsonb_build_object('state', $4::text, 'txid', $5::text, 'settled_at', now()))
        WHERE status = 'requested' AND kind = 'withdrawal' AND detail ? 'bitgo' AND (id::text = $1 OR detail->'bitgo'->>'ref' IN ($2, $6)) RETURNING client_id, amount, currency`,
      [txnId ?? '', String(t.id), ok ? 'confirmed' : 'rejected', t.state, t.txid ?? '', String(t.txRequestId ?? t.pendingApproval ?? '')]))
    for (const w of r.rows) wmAlert(w.client_id, (ok ? 'was sent ' : 'withdrawal FAILED for ') + Number(w.amount).toLocaleString('en-US') + ' ' + w.currency + ' (BitGo)')
  }
  return { ok: true }
})
