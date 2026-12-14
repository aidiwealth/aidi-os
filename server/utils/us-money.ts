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
