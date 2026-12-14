import { caasBalance, caasStableView, caasSend, caasAddress, caasChain } from '~/server/utils/bitgo-caas'
// US customers' money providers, behind one interface. The provider is the country's default (Wealth → Settings) or,
// for a client an admin has moved, the backup. Both hold the money in the customer's own name; Aidi holds none.
//   bitgo  — BitGo Crypto-as-a-Service: a BitGo account (Go Account) per customer.      server/utils/bitgo-caas.ts
//   bridge — Bridge: a wallet and a US account number per customer.                     server/utils/bridge.ts
export interface UsMoney {
  name: 'bitgo' | 'bridge' | null
  view: (clientId: string) => Promise<Record<string, any>>
  address: (clientId: string) => Promise<string>
  chain: (clientId: string) => Promise<string | null>
  send: (clientId: string, allowId: string, amount: number, userId: string, dailyLimit: number) => Promise<{ ok: boolean; id: string }>
  balance: (clientId: string) => Promise<number>
}
const none: UsMoney = {
  name: null,
  view: async () => ({ held_by: null, networks: [], balances: { USDC: 0 }, allowlist: [], txns: [] }),
  address: async () => { throw apiError('off', 'Your account is not available yet.', 400) },
  chain: async () => null,
  send: async () => { throw apiError('off', 'Your account is not available yet.', 400) },
  balance: async () => 0
}
const bridgeMoney: UsMoney = {
  name: 'bridge', view: bridgeStableView, send: bridgeSend, balance: bridgeBalance,
  address: async (id) => { const w = (await bridgeView(id)).wallet; if (!w) throw apiError('invalid', 'Finish verifying with Bridge first.'); return w.address },
  chain: async (id) => (await bridgeView(id)).wallet?.chain ?? null
}
const bitgoMoney: UsMoney = { name: 'bitgo', view: caasStableView, send: caasSend, balance: caasBalance, address: caasAddress, chain: async () => caasChain() }
export async function usMoney(clientId: string): Promise<UsMoney> {
  const r = await railsFor(clientId)
  return r.provider === 'bridge' && r.bridge ? bridgeMoney : r.provider === 'bitgo' && r.caas ? bitgoMoney : none
}

// Deposits read from a US provider are kept in the ledger once each (by the provider's id), so history and monthly
// statements are complete. They do not change a US balance, which is always read from the provider.
export async function keepDeposits(clientId: string, source: 'bridge' | 'bitgo_caas', list: { id: string; currency: string; amount: number | string; detail?: Record<string, unknown>; created_at?: string | null }[]) {
  for (const d of list) {
    if (!d.id || !(Number(d.amount) > 0)) continue
    await db().query(`INSERT INTO wm.wallet_txns (client_id, currency, kind, amount, status, source, reference, detail, created_at)
      SELECT $1, $2, 'deposit', $3, 'confirmed', $4, $5, $6, coalesce($7::timestamptz, now())
      WHERE NOT EXISTS (SELECT 1 FROM wm.wallet_txns WHERE client_id = $1 AND source = $4 AND kind = 'deposit' AND reference = $5)`,
    [clientId, d.currency, Number(d.amount), source, String(d.id), JSON.stringify({ ...(d.detail ?? {}), kept: true }), d.created_at || null]).catch((e) => console.log('[money] keep deposit', (e as Error).message))
  }
}
