// US dollar payouts for Nigerian clients and companies (Aidi Technology Limited): their USDC in the pooled ledger pays
// a saved US bank by ACH or wire. Two providers, set per country with a backup (Wealth → Settings → Naira & dollars):
//   · Bridge (default): each client or company is verified by Bridge in their own name (once, from the Payees page);
//     the US bank is saved at Bridge under them. A payment creates a Bridge transfer on their behalf; Bridge gives a
//     USDC deposit address, and the USDC goes there from the BitGo vault through the usual staff release (Send via
//     BitGo). Bridge then pays the bank in dollars.
//   · Juicyway (backup): Aidi's own Juicyway account pays the bank from its dollar balance at once; the client's USDC
//     is debited in the ledger, and Aidi tops up that balance from the vaults.
// A saved bank remembers its provider (allowlist address "bank:<bridge external account>" or "jw:<beneficiary>").
type Bank = { owner: string; bank: string; routing: string; account: string; type: 'checking' | 'savings'; street: string; city: string; state: string; zip: string }
// Networks Bridge accepts USDC on, matched to the vaults.
const BRIDGE_SRC = ['ethereum', 'base', 'polygon', 'arbitrum', 'solana']

export async function usdOutView(clientId: string) {
  const r = await railsFor(clientId)
  if (!r.usdOut) return null
  if (r.usdOut === 'juicyway') return { provider: 'juicyway' as const, ready: true, started: true, kyc_link: null, tos_link: null }
  const b = await providerRow(clientId, 'bridge'), d = (b?.detail ?? {}) as Record<string, string>
  return { provider: 'bridge' as const, ready: b?.status === 'active', started: !!b, kyc_link: d.kyc_link ?? null, tos_link: d.tos_link ?? null, status: b?.status ?? null }
}
// Bridge: start or check the client's own verification (their name; no wallet or account number for Nigeria).
export async function usdOutStart(clientId: string) {
  if ((await railsFor(clientId)).usdOut !== 'bridge') throw apiError('invalid', 'Nothing to verify for this account.')
  const b = await providerRow(clientId, 'bridge')
  if (b) await bridgeRefresh(clientId); else await bridgeStart(clientId)
  return usdOutView(clientId)
}

export async function usdBankAdd(clientId: string, b: Bank, rail: 'ach' | 'wire', userId: string, hold: number): Promise<{ allow_id: string | null; usable_from: string }> {
  const r = await railsFor(clientId)
  if (r.usdOut === 'bridge') {
    const v = await usdOutView(clientId)
    if (!v?.ready) throw apiError('invalid', 'Verify with our US payout partner first (one time, above).')
    return bridgeBankAdd(clientId, b, userId, hold, rail)
  }
  if (r.usdOut !== 'juicyway') throw apiError('off', 'US dollar payouts are not switched on for this account.', 400)
  const id = await juicywayBeneficiary(b, rail)
  const last4 = b.account.slice(-4), usable = new Date(Date.now() + Math.max(0, hold) * 3600_000)
  const row = (await db().query<{ id: string }>("INSERT INTO wm.crypto_allowlist (client_id, asset, network, address, label, usable_from, created_by) VALUES ($1,'USDC',$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id", [clientId, rail, 'jw:' + id, 'Bank ' + b.bank.slice(0, 30) + ' ••' + last4 + ' (US dollars)', usable.toISOString(), userId])).rows[0]
  wmAlert(clientId, 'saved a US bank for dollar payouts (Juicyway, ' + rail + ')', [['Bank', b.bank + ' ••' + last4], ['Usable from', usable.toISOString()]])
  return { allow_id: row?.id ?? null, usable_from: usable.toISOString() }
}

// Pay a saved US bank: amount in US dollars, taken from the client's USDC (1:1).
export async function usdPayout(clientId: string, allowId: string, amount: number, userId: string, dailyLimit: number, memo: string) {
  if (!(amount > 0)) throw apiError('invalid', 'Enter an amount.')
  const a = (await db().query<{ address: string; network: string; usable_from: string; label: string | null }>("SELECT address, network, usable_from, label FROM wm.crypto_allowlist WHERE id = $1 AND client_id = $2 AND asset = 'USDC' AND network IN ('ach','wire') AND removed_at IS NULL", [allowId, clientId])).rows[0]
  if (!a) throw apiError('invalid', 'Choose one of your saved US banks.')
  if (new Date(a.usable_from) > new Date()) throw apiError('invalid', 'This bank can be paid from ' + new Date(a.usable_from).toLocaleString('en-GB') + '. New payees wait before first use, for your safety.')
  if (amount > await walletAvailable(clientId, 'USDC')) throw apiError('invalid', 'That is more than your available USDC.')
  if (dailyLimit > 0 && (await movedToday(clientId)) + amount > dailyLimit) throw apiError('limit', 'That goes over the daily limit of ' + dailyLimit.toLocaleString('en-US') + '.')
  const rail = a.network as 'ach' | 'wire', to = { label: a.label, network: rail }
  if (a.address.startsWith('jw:')) {
    const tx = (await db().query<{ id: string }>("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, source, detail, created_by) VALUES ($1,'USDC','withdrawal',$2,'requested','juicyway',$3,$4) RETURNING id", [clientId, amount, JSON.stringify({ to, usd_payout: { provider: 'juicyway', rail, state: 'sending' } }), userId])).rows[0]!
    try {
      const p = await juicywayPayout(a.address.slice(3), amount, 'aidi-' + tx.id, memo)
      await db().query("UPDATE wm.wallet_txns SET reference = $2, detail = jsonb_set(detail, '{usd_payout}', (detail->'usd_payout') || jsonb_build_object('id', $2::text, 'state', $3::text)) WHERE id = $1", [tx.id, String(p.id ?? ''), String(p.status ?? 'pending')])
    } catch (e) { await db().query("UPDATE wm.wallet_txns SET status = 'rejected', detail = detail || jsonb_build_object('error', $2::text) WHERE id = $1", [tx.id, (e as Error).message.slice(0, 200)]); throw e }
    wmAlert(clientId, 'paid ' + amount.toLocaleString('en-US') + ' US dollars to a US bank (Juicyway)', [['To', a.label ?? ''], ['Next', 'Top up the Juicyway dollar balance from the vaults by the same amount']])
    return { ok: true, id: tx.id }
  }
  // Bridge: a transfer on the client's behalf; its USDC deposit address is paid from the vault by staff release.
  const b = await providerRow(clientId, 'bridge')
  if (!b?.external_id || b.status !== 'active') throw apiError('invalid', 'Verify with our US payout partner first.')
  const vault = (await activeVaults()).find((v) => v.asset === 'USDC' && BRIDGE_SRC.includes(v.network))
  if (!vault) throw apiError('off', 'No USDC vault is set up on a network our payout partner accepts.', 400)
  const t = await bridge('/transfers', 'POST', { amount: amount.toFixed(2), on_behalf_of: b.external_id, source: { payment_rail: vault.network, currency: 'usdc' }, destination: { payment_rail: rail, currency: 'usd', external_account_id: a.address.slice(5) }, ...(memo ? { client_reference_id: memo.slice(0, 64) } : {}) }, 'usdout-' + allowId + '-' + Date.now())
  const i = (t.source_deposit_instructions ?? {}) as { to_address?: string; amount?: string }
  if (!i.to_address) throw apiError('bridge_error', 'Our payout partner did not return where to send the USDC. Try again.', 502)
  const sendAmt = Number(i.amount ?? amount)
  const tx = (await db().query<{ id: string }>("INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, source, reference, detail, created_by) VALUES ($1,'USDC','withdrawal',$2,'requested','request',$3,$4,$5) RETURNING id",
    [clientId, sendAmt, String(t.id), JSON.stringify({ crypto: { network: vault.network, address: i.to_address, label: a.label }, to, usd_payout: { provider: 'bridge', transfer: String(t.id), rail, usd: amount, state: String(t.state ?? 'awaiting_funds') } }), userId])).rows[0]!
  wmAlert(clientId, 'asked to pay ' + amount.toLocaleString('en-US') + ' US dollars to a US bank (Bridge)', [['To', a.label ?? ''], ['Action', 'Approve in Wealth → client → Wallet (Send via BitGo); Bridge pays the bank once the USDC arrives']])
  return { ok: true, id: tx.id }
}

// Daily: bring Bridge payouts up to date (the bank leg after the USDC has gone).
export async function usdSettle() {
  const open = (await db().query<{ id: string; client_id: string; t: string; state: string }>("SELECT id, client_id, detail->'usd_payout'->>'transfer' AS t, detail->'usd_payout'->>'state' AS state FROM wm.wallet_txns WHERE detail->'usd_payout'->>'provider' = 'bridge' AND coalesce(detail->'usd_payout'->>'state', '') NOT IN ('payment_processed', 'returned', 'refunded', 'error', 'canceled', 'undeliverable') AND created_at > now() - interval '30 days' LIMIT 200")).rows
  for (const o of open) {
    try {
      const st = String((await bridge('/transfers/' + o.t)).state ?? '')
      if (st && st !== o.state) {
        await db().query("UPDATE wm.wallet_txns SET detail = jsonb_set(detail, '{usd_payout,state}', to_jsonb($2::text)) WHERE id = $1", [o.id, st])
        if (['returned', 'refunded', 'error', 'canceled', 'undeliverable'].includes(st)) wmAlert(o.client_id, 'a US dollar payout did not complete (Bridge: ' + st + ')', [['Action', 'Check the transfer at Bridge; any USDC returned goes back to the client']])
      }
    } catch { /* checked again tomorrow */ }
  }
}
