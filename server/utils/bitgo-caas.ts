// BitGo Crypto-as-a-Service: each US customer's own BitGo account (a child enterprise with a Go Account, BitGo Trust
// as custodian), verified by BitGo. The default US money provider. Its calls (accounts, verification, deposit
// details, USDC, sends) arrive in the next update; until then caasReady() is false and no client is served by it.
export const caasReady = () => false
const later = () => apiError('off', 'BitGo accounts are not available yet.', 400)
export const caasChain = () => null
export async function caasStableView(_clientId: string): Promise<Record<string, any>> { return { held_by: 'bitgo', networks: [], balances: { USDC: 0 }, allowlist: [], txns: [] } }
export async function caasBalance(_clientId: string) { return 0 }
export async function caasAddress(_clientId: string): Promise<string> { throw later() }
export async function caasSend(_clientId: string, _allowId: string, _amount: number, _userId: string, _daily: number): Promise<{ ok: true; id: string }> { throw later() }
