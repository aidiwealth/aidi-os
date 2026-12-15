<script setup lang="ts">
// Aidi Wealth: clients (households and businesses, US and Nigeria kept apart), metals, advisers and fees, calculator,
// settings. One menu item; everything else is in the sub-menu here.
useHead({ title: 'Wealth management' })
import { RISK_LEVELS, ASSET_CLASSES, RATING_LABEL, levelLabel, type RiskConfig } from '~/shared/risk'
const route = useRoute(); const router = useRouter()
const TABS: [string, string][] = [['overview', 'Overview'], ['clients', 'Clients'], ['onboarding', 'Onboarding'], ['metals', 'Gold & metals'], ['firms', 'Advisers & fees'], ['calculator', 'Calculator'], ['settings', 'Settings']]
// What needs the team now: onboarding waiting for approval, identity checks not finished, fees due.
const { data: onb } = await useFetch<{ counts: { waiting: number } }>('/api/wm/onboarding', { key: 'wm-onb-counts', default: () => ({ counts: { waiting: 0 } }) })
const needs = computed(() => {
  const out: { text: string; label: string; to: string }[] = []
  const w = onb.value?.counts?.waiting ?? 0; if (w) out.push({ text: w + ' onboarding' + (w === 1 ? '' : 's') + ' waiting for approval', label: 'Review', to: '/wealth-mgmt?t=onboarding' })
  const k = (data.value?.clients ?? []).filter((c: any) => c.status === 'active' && c.kyc_status !== 'verified').length; if (k) out.push({ text: k + ' active client' + (k === 1 ? '' : 's') + ' without a finished identity check', label: 'Clients', to: '/wealth-mgmt?t=clients' })
  for (const f of (data.value?.fees ?? []).filter((x: any) => x.status === 'due').slice(0, 6)) out.push({ text: 'Fee due: ' + (f.client ?? f.firm) + ' · ' + f.kind + (f.period ? ' · ' + f.period : '') + ' · ' + money(f.amount, f.currency), label: 'Billing', to: '/wealth-mgmt?t=firms' })
  return out
})
const tab = computed({ get: () => String(route.query.t ?? 'overview'), set: (v: string) => router.replace({ query: { t: v } }) })
interface Cl { risk_profile?: string | null; risk?: { ok: boolean; over: number; over_high: boolean; high_pct: number }; id: string; name: string; kind: string; tag: string | null; country: string; model: string; status: string; kyc_status: string; email: string | null; user_id: string | null; entity: string | null; totals: { net_worth: number; invested: number; cash: number } }
// Fetched together, not one after another (each wait is a round trip to the server).
const [__p1095_0, __p1095_1] = await Promise.all([
  useFetch<{ fortress?: { US: { key: string; label: string; pct: number; where: string }[]; NG: { key: string; label: string; pct: number; where: string }[]; company_stock: { min: number; max: number; note: string }; retirement_note: string }; providers?: Record<string, boolean>; clients: Cl[]; fees: { id: string; kind: string; period: string | null; amount: number; currency: string; status: string; paid_on: string | null; client: string | null; firm: string | null; note: string | null }[]; metals: Record<string, any>[]; firms: Record<string, any>[]; settings: Record<string, any> }>('/api/wm/overview'),
  useFetch<{ roles: string[] }>('/api/auth/me', { key: 'me' })])
const { data, refresh } = __p1095_0
const { data: me } = __p1095_1
const isAdmin = computed(() => !!me.value?.roles.includes('admin'))
const usd = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(v)
const money = (v: number, c: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(v)
const MODEL: Record<string, string> = { managed: 'Managed', advisor: 'Adviser-connected', self_directed: 'Self-directed' }
const country = ref<'all' | 'US' | 'NG'>('all')
const clients = computed(() => (data.value?.clients ?? []).filter((c) => country.value === 'all' || c.country === country.value))
const sum = (k: 'net_worth' | 'invested' | 'cash', cc?: string) => (data.value?.clients ?? []).filter((c) => !cc || c.country === cc).reduce((a, c) => a + c.totals[k], 0)
const byModel = computed(() => ['managed', 'advisor', 'self_directed'].map((m) => ({ label: MODEL[m]!, value: Math.round(clients.value.filter((c) => c.model === m).reduce((a, c) => a + c.totals.net_worth, 0)) })).filter((x) => x.value > 0))
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.'
// new client
const nc = reactive({ open: false, name: '', kind: 'individual', country: 'US', model: 'advisor', tag: '', contact_name: '', email: '', phone: '', risk_profile: '', msg: '' })
// Risk ratings per asset class and limits per client risk level (admins).
const rk = reactive({ cfg: null as RiskConfig | null, busy: false, msg: '' })
watchEffect(() => { const r = (data.value as { risk?: RiskConfig } | null)?.risk; if (r && !rk.cfg) rk.cfg = JSON.parse(JSON.stringify(r)) })
async function saveRisk() { rk.busy = true; rk.msg = ''; try { await $fetch('/api/wm/risk', { method: 'POST', body: rk.cfg }); rk.msg = 'Saved. Every client is checked against these now.'; await refresh() } catch (e) { rk.msg = err(e) } finally { rk.busy = false } }
async function addClient() { nc.msg = ''; try { const r = await $fetch<{ id: string }>('/api/wm/clients', { method: 'POST', body: { ...nc, open: undefined, msg: undefined } }); nc.open = false; await navigateTo('/wealth-mgmt/clients/' + r.id) } catch (e) { nc.msg = err(e) } }
// metals
const sp = reactive({ gold: null as number | null, silver: null as number | null, msg: '' }); watchEffect(() => { if (data.value) { sp.gold = data.value.settings.gold_usd_oz; sp.silver = data.value.settings.silver_usd_oz } })
async function revalue() { sp.msg = ''; try { const r = await $fetch<{ revalued: number }>('/api/wm/metals/revalue', { method: 'POST', body: { gold: sp.gold || null, silver: sp.silver || null } }); sp.msg = 'Saved. ' + r.revalued + ' holding' + (r.revalued === 1 ? '' : 's') + ' revalued at spot.'; await refresh() } catch (e) { sp.msg = err(e) } }
const metalTotals = computed(() => { let oz = 0, v = 0, c = 0; const g: Record<string, number> = {}; for (const m of data.value?.metals ?? []) { v += m.current_value ?? 0; c += m.cost ?? 0; const metal = m.meta?.metal ?? 'gold'; g[metal] = (g[metal] ?? 0) + Number(m.meta?.ounces ?? 0); oz += Number(m.meta?.ounces ?? 0) } return { oz, v, c, g } })
const hf = reactive({ open: false, edit: null as Record<string, any> | null })
// firms & fees
const ff = reactive({ open: false, id: '', name: '', kind: 'adviser', country: 'US', contact_name: '', email: '', website: '', terms_type: 'percent_of_fee', terms_rate: '' as string | number, terms_amount: '' as string | number, terms_currency: 'USD', terms_frequency: 'annual', notes: '', msg: '' }); const ffile = ref<File | null>(null)
function editFirm(x?: Record<string, any>) { Object.assign(ff, { open: true, id: '', name: '', kind: 'adviser', country: 'US', contact_name: '', email: '', website: '', terms_type: 'percent_of_fee', terms_rate: '', terms_amount: '', terms_currency: 'USD', terms_frequency: 'annual', notes: '', msg: '' }, x ? { ...x, terms_rate: x.terms_rate ?? '', terms_amount: x.terms_amount ?? '' } : {}); ffile.value = null }
async function saveFirm() { const fd = new FormData(); for (const k of ['id', 'name', 'kind', 'country', 'contact_name', 'email', 'website', 'terms_type', 'terms_rate', 'terms_amount', 'terms_currency', 'terms_frequency', 'notes']) fd.append(k, String((ff as Record<string, unknown>)[k] ?? '')); if (ffile.value) fd.append('file', ffile.value)
  try { await $fetch('/api/wm/firms', { method: 'POST', body: fd }); ff.open = false; await refresh() } catch (e) { ff.msg = err(e) } }
async function delFirm() { if (!await askConfirm('Delete ' + ff.name + '?')) return; const fd = new FormData(); fd.append('delete_id', ff.id); await $fetch('/api/wm/firms', { method: 'POST', body: fd }); ff.open = false; await refresh() }
const fe = reactive({ open: false, firm_id: '', kind: 'referral', period: '', amount: '' as string | number, currency: 'USD', note: '', msg: '' })
async function addFee() { try { await $fetch('/api/wm/fees', { method: 'POST', body: { firm_id: fe.firm_id || undefined, kind: fe.kind, period: fe.period, amount: Number(fe.amount), currency: fe.currency, note: fe.note } }); fe.open = false; await refresh() } catch (e) { fe.msg = err(e) } }
async function feeStatus(id: string, status: string) { await $fetch('/api/wm/fees', { method: 'POST', body: { fee_id: id, status } }); await refresh() }
// settings
const cfg = ref<Record<string, any> | null>(null); watchEffect(() => { if (data.value && !cfg.value) cfg.value = JSON.parse(JSON.stringify(data.value.settings)) })
const sm = ref('')
const sc = ref<'US' | 'NG'>('US')
const fort = ref<Record<string, any> | null>(null); watchEffect(() => { if (data.value?.fortress && !fort.value) fort.value = JSON.parse(JSON.stringify(data.value.fortress)) })
const fortSum = computed(() => (fort.value?.[sc.value] ?? []).reduce((a: number, x: { pct: number }) => a + Number(x.pct || 0), 0))
const OPTS: { k: string; group: 'svc' | 'int'; where: 'both' | 'US' | 'NG'; title: string; desc: string; licence?: boolean; key?: string }[] = [
  { k: 'advisor', group: 'svc', where: 'both', title: 'Adviser-connected', desc: 'Refer clients to licensed advisers and platforms; earn referral fees; track their holdings here.' },
  { k: 'self_directed', group: 'svc', where: 'both', title: 'Self-directed', desc: 'Clients use our tools for a monthly subscription and make their own decisions. No recommendations.' },
  { k: 'advice', group: 'svc', where: 'both', title: 'Recommendations and trades for clients', desc: 'Public markets proposes trades and pre-IPO allocations for client accounts under the Playbook, every day after the close, and the team approves them. Off: client accounts are tracked only.', licence: true },
  { k: 'managed', group: 'svc', where: 'both', title: 'Managed accounts', desc: 'We manage the money in dedicated accounts for an advisory fee.', licence: true },
  { k: 'savings', group: 'int', where: 'both', title: 'Savings plans', desc: 'Fixed-rate savings for self-directed clients, with monthly interest and certificates.', licence: true },
  { k: 'plaid', group: 'int', where: 'US', title: 'Bank linking (Plaid)', desc: 'Clients link their banks to show live balances next to their investments.', key: 'plaid' },
  { k: 'alpaca', group: 'int', where: 'US', title: 'Alpaca', desc: 'US stocks, ETFs and crypto: account opening with KYC, cash, client-placed orders, transfers.', licence: true, key: 'alpaca' },
  { k: 'trade_fund', group: 'int', where: 'NG', title: 'Pay for trading from balances', desc: 'Nigerian clients move money into their trading account from their stablecoins or naira (bought at a locked price), through Aidi\'s trading account. Not offered in the US: US clients fund trading from their own bank.', licence: true, key: 'alpaca_firm' },
  { k: 'busha_rails', group: 'int', where: 'NG', title: 'Busha', desc: 'Naira in to a Busha account number per deposit, converted to USDT or USDC in BitGo; cash out to the client\'s bank. Needs Stablecoins (BitGo vaults) on.', licence: true, key: 'busha' },
  { k: 'bridge', group: 'int', where: 'US', title: 'Bridge', desc: 'A Bridge account per client or company, in their own name: a US account number, a USDC wallet, and sends to saved addresses and banks. Bridge holds the money; Aidi never does.', licence: true, key: 'bridge' },
  { k: 'bitgo_caas', group: 'int', where: 'US', title: 'BitGo (Crypto-as-a-Service)', desc: 'A BitGo account per client or company, in their own name, with BitGo Trust as custodian: dollars in by wire (with their memo), dollars ↔ USDC, and sends to saved addresses and banks. Needs BitGo Express and the BitGo settings below.', licence: true, key: 'bitgo_caas' },
  { k: 'finvry_money', group: 'int', where: 'both', title: 'Aidi Money for companies', desc: 'Aidi Business companies open Aidi Money in Banking & Treasury. US: held by Bridge in the company\'s name. Nigeria: naira and stablecoins held by Aidi Technology Limited. Hidden from companies while off.', licence: true },
  { k: 'treasury', group: 'int', where: 'NG', title: 'Treasury for Nigerian companies', desc: 'Fixed-rate plans of 3, 6 or 12 months on naira held by Aidi Technology Limited. Not offered in the US, where Aidi holds no customer money.', licence: true },
  { k: 'usd_account', group: 'int', where: 'US', title: 'USD account and payouts', desc: 'Aidi Business, US company track: account details, money in by ACH and wire, dollar and USDC payouts. A company can be switched on or off on its client page.' },
  { k: 'ng_company_track', group: 'int', where: 'NG', title: 'Nigerian company track', desc: 'Onboarding of Nigerian-registered companies. Off: they can ask, and join a list; you switch it on for pilot companies on their client page.' },
  { k: 'naira_conversion', group: 'int', where: 'NG', title: 'Naira conversion (Aidi Business)', desc: 'Naira in and naira out for companies, through the naira partner chosen under Naira & dollars.' },
  { k: 'usdt_balances', group: 'int', where: 'both', title: 'USDT balances (Aidi Business)', desc: 'Companies can hold USDT. Off: every company stablecoin balance is USDC.' },
  { k: 'rate_display', group: 'int', where: 'both', title: 'Rate display (Aidi Business)', desc: 'Show treasury rates and interest to companies. Off: terms are shown without any rate or yield figure.' },
  { k: 'wealth_invite', group: 'int', where: 'both', title: 'Wealth invitation', desc: 'Founders you mark as eligible (pilot switch on their client page) see an invitation to Aidi wealth inside Aidi Business. Never shown to everyone.' },
  { k: 'fund_offers', group: 'int', where: 'both', title: 'Fund interests for outside clients', desc: 'Show deal flow and fund interests to outside clients. Off until counsel confirms the offering route. The family\'s own clients are unaffected.', licence: true },
  { k: 'client_ai', group: 'int', where: 'both', title: 'Aidi AI for clients', desc: 'Clients can ask Aidi AI about their own account (holdings, accounts, plan, documents, setup). It sees only that client\'s records, gives no buy or sell advice, and uses the wealth client AI allowance.' },
  { k: 'stable', group: 'int', where: 'NG', title: 'Stablecoins (BitGo)', desc: 'USDT and USDC for Nigerian clients, held by Aidi Technology Limited in BitGo: deposits to the client\'s own address, withdrawals to saved addresses after staff approval, naira conversion through Busha.', licence: true, key: 'bitgo' },
  { k: 'usd_payouts', group: 'int', where: 'NG', title: 'US dollar payouts', desc: 'Nigerian clients and companies pay US banks by ACH or wire from their USDC. Bridge (default) verifies each of them in their own name; Juicyway (backup) pays from Aidi\'s Juicyway dollar balance.', licence: true, key: 'bridge' },
  { k: 'juicyway', group: 'int', where: 'NG', title: 'Juicyway (backup)', desc: 'Backup for US dollar payouts: Aidi\'s Juicyway account pays the client\'s US bank from its dollar balance; top it up from the vaults. Serves only clients you move to it, or everyone if you make it the default.', licence: true, key: 'juicyway' },
  { k: 'nomba', group: 'int', where: 'NG', title: 'Nomba (backup)', desc: 'A naira account number in the client\'s own name with a naira balance; Convert pays Busha from it for USDT or USDC. Serves only clients you move to Nomba, or everyone if you make it the default.', licence: true, key: 'nomba' },
  { k: 'busha', group: 'int', where: 'NG', title: 'Busha', desc: 'Crypto buy and sell in naira, recorded to the client\'s holdings.', licence: true, key: 'busha' }]
const banks = reactive<Record<string, Record<string, string>>>({ US: {}, NG: {} })
watchEffect(() => { const b = (data.value?.settings as { banks?: Record<string, Record<string, string>> } | undefined)?.banks; if (b) { Object.assign(banks.US, b.US ?? {}); Object.assign(banks.NG, b.NG ?? {}) } })
// A switch for a feature that needs a licence turns on after a notice; the audit log keeps who turned it on and when.
const GATED: Record<string, string> = { bitgo_caas: 'US accounts at BitGo', advice: 'Personal investment plans', managed: 'Managed accounts', savings: 'Savings plans', treasury: 'Treasury', fund_offers: 'Fund interests for outside clients', finvry_money: 'Aidi Money for companies', usd_account: 'USD account and payouts', bridge: 'US accounts at Bridge', stable: 'Stablecoins (BitGo)', busha_rails: 'Naira in and out (Busha)', nomba: 'Naira wallet (Nomba)', busha: 'Crypto trading (Busha)', alpaca: 'Trading (Alpaca)', ng_company_track: 'Nigerian company track', naira_conversion: 'Naira conversion for companies' }
async function saveSettings() {
  sm.value = ''
  const was = (data.value?.settings ?? {}) as Record<string, Record<string, unknown>>
  // A feature that needs a licence or partner approval turns on straight away, after a notice (the switch is logged).
  const turning = (['US', 'NG'] as const).flatMap((c) => Object.keys(GATED).filter((k) => (cfg.value as any)?.[c]?.[k] && !was[c]?.[k]).map((k) => GATED[k] + ' (' + (c === 'US' ? 'United States' : 'Nigeria') + ')'))
  if (turning.length && !await askConfirm((turning.length === 1 ? turning[0] + ' needs' : turning.join(', ') + ' need') + ' a licence or partner approval before real clients rely on it. It turns on now; make sure the approval is in place, or try it with test accounts first.', { title: 'Needs a licence', ok: 'Turn on' })) return
  const approvals: Record<string, string> = {}
  try { await $fetch('/api/wm/settings', { method: 'POST', body: { fortress: fort.value ? { ...fort.value, US: fort.value.US.map((x: any) => ({ ...x, pct: Number(x.pct) })), NG: fort.value.NG.map((x: any) => ({ ...x, pct: Number(x.pct) })) } : undefined, US: { ...cfg.value!.US, busha: false }, NG: { ...cfg.value!.NG, alpaca: false, mpr: typeof cfg.value!.NG.mpr === 'number' ? cfg.value!.NG.mpr : null, mpr_as_of: cfg.value!.NG.mpr_as_of || null },  advisory_tiers: cfg.value!.advisory_tiers, banks, approvals } }); sm.value = 'Saved.'; await refresh(); snap.value = curSnap() } catch (e) { sm.value = err(e) }
}
// Settings: a menu of sections; each switch keeps its own settings right under it.
const SECT_GROUPS = [{ t: 'Offer', s: [{ k: 'services', t: 'Services' }, { k: 'products', t: 'Products' }, { k: 'accred', t: 'Accreditation' }] }, { t: 'Money', s: [{ k: 'stable', t: 'Stablecoins & dollars' }, { k: 'vaults', t: 'Vaults & keys' }, { k: 'rails', t: 'Naira' }, { k: 'trading', t: 'Trading payments' }, { k: 'finvry', t: 'Aidi Money for companies' }] }, { t: 'Pricing', s: [{ k: 'pricing', t: 'Fees & pricing' }, { k: 'savings', t: 'Savings plans' }] }, { t: 'Guidance', s: [{ k: 'fortress', t: 'Fortress balance sheet' }, { k: 'risk', t: 'Risk levels' }] }, { t: 'Admin', s: [{ k: 'entities', t: 'Operating entities' }, { k: 'bank', t: 'Bank for invoices' }] }]
const SECT_OPTS: Record<string, string[]> = { services: ['advisor', 'self_directed', 'advice', 'managed'], products: ['plaid', 'alpaca', 'client_ai', 'busha', 'fund_offers'], stable: ['bitgo_caas', 'bridge', 'stable'], rails: ['busha_rails', 'nomba', 'usd_payouts', 'juicyway'], trading: ['trade_fund'], finvry: ['finvry_money', 'usd_account', 'ng_company_track', 'naira_conversion', 'usdt_balances', 'treasury', 'rate_display', 'wealth_invite'], savings: ['savings'] }
const SECT_TITLE: Record<string, [string, string]> = { services: ['Services', 'How you work with clients.'], products: ['Products', 'What clients can use.'], stable: ['Stablecoins & dollars', 'US: each client\'s own account, in their name, at BitGo (default) or Bridge (backup); Aidi holds none. Nigeria: USDT and USDC held by Aidi Technology Limited in BitGo vaults.'], rails: ['Naira', 'Naira in and out for Nigerian clients and companies: Busha (default) or Nomba (backup), always converted through Busha.'], trading: ['Trading payments', 'Nigerian clients paying for trading from their balances.'], finvry: ['Aidi Money for companies', 'Aidi Money, treasury and the switches for companies. Only internal test accounts can differ, on their client page.'], savings: ['Savings plans', 'Fixed-rate savings for self-directed clients.'] }
const sect = ref('services')
interface OpEnt { id: string | null; name: string; country: 'US' | 'NG'; parent: string | null; status: string; is_default: boolean; features: string[] }
const OP_FEATURES: [string, string][] = [['aidi', 'Aidi (wealth)'], ['aidi_business', 'Aidi Business'], ['aidi_money', 'Aidi Money'], ['advice', 'Investment plans'], ['managed', 'Managed accounts'], ['treasury', 'Treasury'], ['brokerage', 'Brokerage'], ['custody', 'Holding customer funds'], ['fund_offers', 'Fund interests']]
const opEnt = ref<OpEnt[]>([]), entMsg = ref('')
watch(sect, async (k) => { if (k === 'entities' && !opEnt.value.length) { try { opEnt.value = (await $fetch<{ entities: OpEnt[] }>('/api/wm/operating-entities')).entities } catch (e) { entMsg.value = err(e) } } })
async function saveEntity(e: OpEnt) {
  entMsg.value = ''
  try { await $fetch('/api/wm/operating-entities', { method: 'POST', body: { ...e, id: e.id ?? undefined, parent: e.parent || null } }); opEnt.value = (await $fetch<{ entities: OpEnt[] }>('/api/wm/operating-entities')).entities; entMsg.value = 'Saved.' } catch (x) { entMsg.value = err(x) }
}
const optsFor = (k: string) => (SECT_OPTS[k] ?? []).map((x) => OPTS.find((o) => o.k === x)!).filter((o) => o && (o.where === 'both' || o.where === sc.value))
const optsHere = (g: 'svc' | 'int') => OPTS.filter((x) => x.group === g && (x.where === 'both' || x.where === sc.value))
const countOn = (g: 'svc' | 'int') => ({ on: optsHere(g).filter((o) => cfg.value?.[sc.value]?.[o.k]).length, all: optsHere(g).length })
const keysMissing = computed(() => optsHere('int').filter((o) => o.key && cfg.value?.[sc.value]?.[o.k] && !data.value?.providers?.[o.key]).length)
const licOn = computed(() => OPTS.filter((o) => o.licence && (o.where === 'both' || o.where === sc.value) && cfg.value?.[sc.value]?.[o.k]).length)
const connected = computed(() => { const ks = [...new Set(OPTS.filter((o) => o.key && (o.where === 'both' || o.where === sc.value)).map((o) => o.key!))]; return { on: ks.filter((k) => data.value?.providers?.[k]).length, all: ks.length } })
function sectNote(k: string): { t: string; warn: boolean } {
  if (k === 'accred') { const v = cfg.value?.[sc.value]; return { t: v?.accred_enforce && v?.accred_ask ? 'Enforced' : v?.accred_ask ? 'Asked' : 'Off', warn: false } }
  if (k === 'fortress') return { t: fortSum.value === 100 ? '' : fortSum.value + '%', warn: fortSum.value !== 100 }
  const os = optsFor(k); if (!os.length) return { t: '', warn: false }
  const on = os.filter((o) => cfg.value?.[sc.value]?.[o.k])
  if (on.some((o) => o.key && !data.value?.providers?.[o.key])) return { t: 'Keys', warn: true }
  return { t: os.length === 1 ? (on.length ? 'On' : 'Off') : on.length + ' on', warn: false }
}
const snap = ref('')
const curSnap = () => JSON.stringify([cfg.value, fort.value, banks])
watch([cfg, fort], () => { if (cfg.value && !snap.value) snap.value = curSnap() }, { immediate: true })
const dirty = computed(() => !!snap.value && curSnap() !== snap.value)
function discard() { cfg.value = JSON.parse(JSON.stringify(data.value!.settings)); if (data.value?.fortress) fort.value = JSON.parse(JSON.stringify(data.value.fortress)); const b = (data.value?.settings as { banks?: Record<string, Record<string, string>> } | undefined)?.banks ?? {}; banks.US = { ...(b.US ?? {}) }; banks.NG = { ...(b.NG ?? {}) }; snap.value = curSnap(); sm.value = '' }
const SW: [string, string, string][] = [['advice', 'Recommendations and trades for clients', 'both'], ['advisor', 'Adviser-connected (referrals)', 'both'], ['self_directed', 'Self-directed (subscription)', 'both'], ['managed', 'Managed accounts (advisory fee, needs RIA / licence)', 'both'], ['plaid', 'Bank linking (Plaid)', 'US'], ['savings', 'Savings plans (needs licence)', 'both'], ['alpaca', 'Alpaca: stocks, ETFs and crypto, wallet (needs licence)', 'US'], ['busha', 'Busha: crypto (needs licence)', 'NG']]
</script>
<template>
  <section v-if="data">
    <div class="hd"><div><p class="label">Aidi Wealth</p><h1>Wealth management</h1></div><div class="acts"><button class="btn" @click="nc.open = true">Add a wealth client</button></div></div>
    <nav class="sub"><button v-for="[k, l] in TABS" :key="k" :class="{ on: tab === k }" @click="tab = k">{{ l }}</button></nav>
    <template v-if="tab === 'overview'">
      <WmAnalytics part="kpis" />
      <MarketWidget editable />
      <WmAnalytics part="charts" />
      <div v-if="needs.length" class="card needs"><h3>Needs you</h3><div v-for="n in needs" :key="n.text" class="rw"><span>{{ n.text }}</span><NuxtLink :to="n.to" class="lk">{{ n.label }} →</NuxtLink></div></div>
      <div class="card note"><b>What is switched on</b><span v-for="c in ['US', 'NG']" :key="c">{{ c === 'US' ? 'US' : 'Nigeria' }}: {{ SW.filter(([k, , w]) => (w === 'both' || w === c) && data!.settings[c][k]).map(([, l]) => l.replace(/ \(.*\)/, '')).join(', ') || 'nothing yet' }}</span><span class="mut">US and Nigerian clients are run by separate entities and never cross-sold.</span></div>
    </template>
    <template v-else-if="tab === 'clients'">
      <div class="flt"><button v-for="c in ['all', 'US', 'NG']" :key="c" :class="{ on: country === c }" @click="country = c as 'all'">{{ c === 'all' ? 'All' : c === 'US' ? 'United States' : 'Nigeria' }}</button></div>
      <div class="card tc"><table v-if="clients.length" class="table"><thead><tr><th>Client</th><th>Country</th><th>Service</th><th>KYC</th><th>Risk</th><th>Portal</th><th class="n">Net worth</th></tr></thead><tbody>
        <tr v-for="c in clients" :key="c.id"><td><NuxtLink :to="'/wealth-mgmt/clients/' + c.id"><b>{{ c.name }}</b></NuxtLink><span class="s">{{ c.kind }}{{ c.tag ? ' · ' + c.tag : '' }} · {{ c.status }}</span></td><td>{{ c.country === 'US' ? 'United States' : 'Nigeria' }}</td><td>{{ MODEL[c.model] }}</td><td><span class="st" :class="c.kyc_status">{{ c.kyc_status.replace('_', ' ') }}</span></td><td>{{ c.risk_profile ? levelLabel(c.risk_profile) : 'Not set' }}<span v-if="c.risk_profile && c.risk && !c.risk.ok && (c.risk.over || c.risk.over_high)" class="s rw">{{ c.risk.over ? c.risk.over + ' above level' : 'Over high-risk limit' }}</span></td><td>{{ c.user_id ? 'Invited' : '—' }}</td><td class="n"><b>{{ usd(c.totals.net_worth) }}</b></td></tr></tbody></table>
        <EmptyState v-else compact icon="wealth" title="No wealth clients yet" text="Add the individuals, families and businesses you handpick. Each is tied to the US or Nigerian entity and only sees their own household."><button class="btn" @click="nc.open = true">Add a wealth client</button></EmptyState></div>
    </template>
    <template v-else-if="tab === 'metals'">
      <WmMetals :items="(data.metals as any[])" :spot-as-of="data.settings.spot_as_of" :can-edit="isAdmin || !!me?.roles.includes('gp')" @add="hf.open = true; hf.edit = null" @edit="(m: any) => { hf.open = true; hf.edit = { ...m, cost: m.cost, current_value: m.current_value } }" @changed="refresh()" />
      <AppModal :open="hf.open" :title="hf.edit ? 'Edit metal holding' : 'Add a metal holding (group)'" wide @close="hf.open = false"><HoldingForm :key="hf.edit?.id ?? 'new'" :client-id="hf.edit?.wm_client_id ?? null" :edit="hf.edit ?? { category: 'precious_metals', meta: { dealer: 'APMEX', vault: 'APMEX Citadel vault', valuation: 'manual' } }" @saved="hf.open = false; refresh()" @close="hf.open = false" /></AppModal>
    </template>
    <template v-else-if="tab === 'firms'">
      <div class="card tc"><div class="ch"><h3>Advisers and platforms we refer to</h3><button class="btn secondary sm" @click="editFirm()">Add a firm</button></div>
        <table v-if="data.firms.length" class="table"><thead><tr><th>Firm</th><th>Country</th><th>Our referral terms</th><th>Clients</th><th /></tr></thead><tbody>
          <tr v-for="x in data.firms" :key="x.id"><td><b>{{ x.name }}</b><span class="s">{{ x.kind }}{{ x.contact_name ? ' · ' + x.contact_name : '' }}</span></td><td>{{ x.country ?? '—' }}</td><td>{{ x.terms_type === 'percent_of_fee' ? (x.terms_rate ?? '?') + '% of their fee' : money(x.terms_amount ?? 0, x.terms_currency) + ' flat' }} · {{ x.terms_frequency.replace('_', '-') }}<span v-if="x.agreement_doc_id" class="s">Agreement on file</span></td><td>{{ x.clients }}</td><td><button class="lk" @click="editFirm(x)">Edit</button></td></tr></tbody></table>
        <p v-else class="mut pad">Add each firm with the referral terms in your agreement: a percentage of their fee, or a flat amount.</p></div>
      <div class="card tc"><div class="ch"><h3>Fees</h3><button class="btn secondary sm" @click="Object.assign(fe, { open: true, firm_id: '', kind: 'referral', period: '', amount: '', currency: 'USD', note: '', msg: '' })">Record a fee</button></div>
        <table v-if="data.fees.length" class="table"><thead><tr><th>From</th><th>Type</th><th>Period</th><th class="n">Amount</th><th>Status</th><th /></tr></thead><tbody>
          <tr v-for="f in data.fees" :key="f.id"><td>{{ f.client ?? f.firm }}</td><td>{{ f.kind }}</td><td>{{ f.period ?? '—' }}</td><td class="n">{{ money(f.amount, f.currency) }}</td><td><span class="st" :class="f.status">{{ f.status }}{{ f.paid_on ? ' ' + f.paid_on : '' }}</span></td><td><button v-if="f.status !== 'paid'" class="lk" @click="feeStatus(f.id, 'paid')">Mark paid</button><button v-else class="lk" @click="feeStatus(f.id, 'due')">Undo</button></td></tr></tbody></table>
        <p v-else class="mut pad">Subscription, advisory and referral fees. Marking one paid posts it to the books of Aidi Wealth LLC (US) or Aidi Technology Limited (Nigeria).</p></div>
      <AppModal :open="ff.open" :title="ff.id ? 'Edit firm' : 'Add a firm'" wide @close="ff.open = false"><div class="fm"><div class="g3"><label>Name<input v-model="ff.name" maxlength="200"></label><label>Type<select v-model="ff.kind"><option value="adviser">Adviser</option><option value="platform">Platform</option><option value="dealer">Dealer</option><option value="other">Other</option></select></label><label>Country<select v-model="ff.country"><option value="US">United States</option><option value="NG">Nigeria</option></select></label>
          <label>Contact<input v-model="ff.contact_name"></label><label>Email<input v-model="ff.email"></label><label>Website<input v-model="ff.website"></label>
          <label>Referral terms<select v-model="ff.terms_type"><option value="percent_of_fee">% of their fee</option><option value="flat">Flat amount</option></select></label><label v-if="ff.terms_type === 'percent_of_fee'">Rate %<input v-model="ff.terms_rate" type="number" min="0" step="0.01"></label><label v-else>Amount<input v-model="ff.terms_amount" type="number" min="0"></label><label>Paid<select v-model="ff.terms_frequency"><option value="one_off">One-off</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="annual">Yearly</option></select></label></div>
        <label>Referral agreement (PDF)<DropZone compact accept=".pdf" @change="ffile = ($event.target as HTMLInputElement).files?.[0] ?? null" /></label><label>Notes<textarea v-model="ff.notes" rows="2" /></label><p v-if="ff.msg" class="error">{{ ff.msg }}</p></div>
        <template #foot><button v-if="ff.id && isAdmin" class="btn secondary danger" @click="delFirm">Delete</button><button class="btn secondary" @click="ff.open = false">Cancel</button><button class="btn" :disabled="!ff.name" @click="saveFirm">Save</button></template></AppModal>
      <AppModal :open="fe.open" title="Record a referral fee" @close="fe.open = false"><div class="fm"><label>Firm<select v-model="fe.firm_id"><option value="">Choose</option><option v-for="x in data.firms" :key="x.id" :value="x.id">{{ x.name }}</option></select></label><div class="g3"><label>Period<input v-model="fe.period" placeholder="e.g. Q4 2026"></label><label>Amount<input v-model="fe.amount" type="number" min="0"></label><label>Currency<select v-model="fe.currency"><option>USD</option><option>NGN</option></select></label></div><label>Note<input v-model="fe.note"></label><p v-if="fe.msg" class="error">{{ fe.msg }}</p></div>
        <template #foot><button class="btn secondary" @click="fe.open = false">Cancel</button><button class="btn" :disabled="!fe.firm_id || fe.amount === ''" @click="addFee">Save</button></template></AppModal>
    </template>
    <WmOnboarding v-else-if="tab === 'onboarding'" />
    <WealthCalculator v-else-if="tab === 'calculator'" />
    <template v-else-if="tab === 'settings' && cfg">
      <p v-if="!isAdmin" class="mut">Only admins can change these settings.</p>
      <div class="slay">
        <aside class="sside">
          <div class="ctab"><button v-for="c in (['US', 'NG'] as const)" :key="c" type="button" :class="{ on: sc === c }" @click="sc = c"><b>{{ c === 'US' ? 'United States' : 'Nigeria' }}</b><span>{{ c === 'US' ? 'Aidi Wealth LLC' : 'Aidi Technology Ltd' }}</span></button></div>
          <nav class="snav">
            <template v-for="g in SECT_GROUPS" :key="g.t"><h6>{{ g.t }}</h6>
              <button v-for="s in g.s" :key="s.k" type="button" :class="{ on: sect === s.k }" @click="sect = s.k"><span>{{ s.t }}</span><em :class="{ w: sectNote(s.k).warn }">{{ sectNote(s.k).t }}</em></button></template>
          </nav>
        </aside>
        <div class="smain">
          <p class="mut snote">US and Nigerian clients are run by separate entities and never cross-sold. Each country has its own services, products and pricing.</p>
          <div v-if="sect === 'services' || sect === 'products'" class="ssum">
            <div><span>Services on</span><b>{{ countOn('svc').on }} of {{ countOn('svc').all }}</b><em>{{ sc === 'US' ? 'US' : 'Nigerian' }} clients</em></div>
            <div><span>All products on</span><b>{{ countOn('int').on }} of {{ countOn('int').all }}</b><em>{{ keysMissing ? keysMissing + ' need keys' : 'All keys set' }}</em></div>
            <div><span>Needs a licence</span><b>{{ licOn }}</b><em>switched on</em></div>
            <div><span>Providers connected</span><b>{{ connected.on }} of {{ connected.all }}</b><em>keys in server settings</em></div>
          </div>
          <section v-if="SECT_OPTS[sect]" class="ssec">
            <div class="ssh"><h2>{{ SECT_TITLE[sect]![0] }}</h2><p>{{ SECT_TITLE[sect]![1] }}</p></div>
            <div v-if="(sect === 'rails' && sc === 'NG') || (sect === 'stable' && sc === 'US')" class="srow dflt">
              <div class="stx"><b>Default provider</b><p>{{ sc === 'US' ? 'Serves every US client and company. The other one is the backup: move a client to it from their page, for example if a provider has problems.' : 'Serves every Nigerian client and company. The other one is the backup: move a client to it from their page.' }} Changing it takes effect at once. Clients already set up keep their money where it is.</p></div>
              <label class="fld sfix"><select v-if="sc === 'US'" v-model="cfg.US.money_default" :disabled="!isAdmin" aria-label="Default provider"><option value="bitgo">BitGo</option><option value="bridge">Bridge</option></select><select v-else v-model="cfg.NG.naira_default" :disabled="!isAdmin" aria-label="Default provider"><option value="busha">Busha</option><option value="nomba">Nomba</option></select></label></div>
            <div v-if="sect === 'rails' && sc === 'NG'" class="srow dflt">
              <div class="stx"><b>CBN rate (MPR)</b><p>The Central Bank of Nigeria's policy rate, shown on the market strip for Nigerian clients next to the live dollar-to-naira rate. Update it after each CBN meeting; leave it empty to hide it.</p></div>
              <span class="ssub mpr"><label class="fld">Rate<span class="in"><input v-model.number="cfg.NG.mpr" type="number" min="0" max="100" step="0.25" :disabled="!isAdmin" aria-label="CBN rate"><em>%</em></span></label><label class="fld">Since<input v-model="cfg.NG.mpr_as_of" type="date" :disabled="!isAdmin" aria-label="Rate set on"></label></span></div>
            <div v-for="o in optsFor(sect)" :key="o.k" class="srow">
              <div class="stx"><b>{{ o.title }}</b><p>{{ o.desc }}</p>
                <div v-if="o.licence || o.key" class="sst"><span v-if="o.key" class="sdot" :class="data.providers?.[o.key] ? 'ok' : 'no'"><i />{{ data.providers?.[o.key] ? 'Connected' : 'Keys not set' }}</span><span v-if="o.licence" class="sdot lic"><i />Needs licence</span></div></div>
              <label class="tg"><input v-model="cfg[sc][o.k]" type="checkbox" :disabled="!isAdmin" :aria-label="o.title"><i /></label>
              <div v-if="o.k === 'usd_payouts' && cfg.NG.usd_payouts" class="ssub">
                <label class="fld">Default provider<select v-model="cfg.NG.usd_payout_default" :disabled="!isAdmin"><option value="bridge">Bridge</option><option value="juicyway">Juicyway</option></select><small>Move a single client from their page. Needs the stablecoin vaults on; Bridge pays from a USDC vault on Ethereum, Base, Polygon, Arbitrum or Solana.</small></label></div>
              <div v-if="o.k === 'bridge' && cfg.US.bridge" class="ssub">
                <label class="fld">USDC network<select v-model="cfg.US.bridge_chain" :disabled="!isAdmin"><option value="base">Base</option><option value="solana">Solana</option><option value="ethereum">Ethereum</option><option value="polygon">Polygon</option><option value="arbitrum">Arbitrum</option></select><small>For new wallets. Existing wallets keep their network.</small></label>
                <label class="fld">New addresses and banks wait<span class="in"><input v-model.number="cfg.US.stable_hold_hours" type="number" min="0" max="168" :disabled="!isAdmin"><em>hours</em></span><small>Before first use.</small></label>
                <label class="fld">Daily limit per client<span class="in"><input v-model.number="cfg.US.stable_daily" type="number" min="0" step="100" :disabled="!isAdmin"><em>USDC</em></span><small>0 = no limit.</small></label></div>
              <div v-if="o.k === 'stable' && cfg[sc].stable" class="ssub">
                <label class="fld">New withdrawal addresses wait<span class="in"><input v-model.number="cfg[sc].stable_hold_hours" type="number" min="0" max="168" :disabled="!isAdmin"><em>hours</em></span><small>24–48 hours stops most account-takeover theft.</small></label>
                <label class="fld">Daily limit per client<span class="in"><input v-model.number="cfg[sc].stable_daily" type="number" min="0" step="100" :disabled="!isAdmin"><em>USDT/USDC</em></span><small>Conversions in plus withdrawals, per 24 hours. 0 = no limit.</small></label></div>
              <div v-if="o.k === 'nomba' && cfg.NG.nomba && sc === 'NG'" class="ssub">
                <label class="fld">Pay naira withdrawals automatically up to<span class="in"><em>₦</em><input v-model.number="cfg.NG.nomba_auto" type="number" min="0" step="1000" :disabled="!isAdmin"></span><small>Above this, staff approve each one. 0 = staff approve every withdrawal.</small></label></div>
              <div v-if="o.k === 'trade_fund' && cfg[sc].trade_fund" class="ssub">
                <label class="fld">Straight through up to<span class="in"><em>$</em><input v-model.number="cfg[sc].trade_fund_auto" type="number" min="0" step="100" :disabled="!isAdmin"></span><small>Above this, staff approve each one. 0 = staff approve every one.</small></label>
                <label class="fld">Fee<span class="in"><input v-model.number="cfg[sc].trade_fund_fee" type="number" min="0" max="10" step="0.1" :disabled="!isAdmin"><em>%</em></span><small>Taken from what goes into the trading account. 0 = no fee.</small></label>
                <div class="fld"><span>Firm account</span><span class="ro">{{ data.providers?.alpaca_firm ? 'Set' : 'Not set' }}</span><small>NUXT_ALPACA_FIRM_ACCOUNT_ID</small></div></div>
              <div v-if="o.k === 'finvry_money' && cfg[sc].finvry_money" class="ssub">
                <label class="fld">Monthly add-on<span class="in"><em>{{ sc === 'NG' ? '₦' : '$' }}</em><input v-model.number="cfg[sc].money_addon" type="number" min="0" step="1" :disabled="!isAdmin"><em>/ month</em></span><small>Billed to their {{ $biz }} wallet from approval. 0 = free.</small></label>
                <label class="fld">Fee per conversion<span class="in"><input v-model.number="cfg[sc].money_fee_pct" type="number" min="0" max="10" step="0.05" :disabled="!isAdmin"><em>%</em></span><small>{{ sc === 'NG' ? 'On naira in and out.' : 'On dollars in through Bridge.' }}</small></label>
                <div class="fld"><span>Companies</span><span class="ro">Tagged {{ $biz }} on Clients</span><small><button class="lk" type="button" @click="tab = 'clients'">Review on Clients →</button></small></div></div>
              <div v-if="o.k === 'treasury' && cfg[sc].treasury" class="ssub">
                <div class="fld s2"><span>Rates, % a year{{ sc === 'NG' ? ' (naira)' : ' (US dollars)' }}; blank = not offered</span><div class="r3"><label v-for="m in ['3', '6', '12']" :key="m"><small>{{ m }} months</small><input :value="(cfg[sc].treasury_rates ?? {})[m] || ''" type="number" min="0" max="100" step="0.05" :disabled="!isAdmin" :aria-label="m + '-month rate'" @input="cfg[sc].treasury_rates = { ...(cfg[sc].treasury_rates ?? {}), [m]: Number(($event.target as HTMLInputElement).value) || 0 }"></label></div></div>
                <label class="fld">Minimum<span class="in"><em>{{ sc === 'NG' ? '₦' : '$' }}</em><input v-model.number="cfg[sc].treasury_min" type="number" min="0" step="100" :disabled="!isAdmin"></span></label>
                <label class="fld s2">Ending a plan early<select v-model="cfg[sc].treasury_early" :disabled="!isAdmin"><option value="earned">Interest earned so far is paid</option><option value="none">No interest is paid</option></select></label></div>
              <div v-if="o.k === 'savings' && cfg[sc].savings" class="ssub">
                <label class="fld">Held with<select v-model="cfg[sc].savings_provider" :disabled="!isAdmin"><option v-if="sc === 'US'" value="alpaca">Alpaca</option><option v-if="sc === 'NG'" value="busha">Busha</option><option value="manual">Another vendor (recorded manually)</option></select></label>
                <label v-if="cfg[sc].savings_provider === 'manual'" class="fld">Vendor<input v-model="cfg[sc].savings_vendor" :disabled="!isAdmin" placeholder="e.g. Cowrywise (Sprout)"></label>
                <label class="fld">Interest rate<span class="in"><input v-model.number="cfg[sc].savings_rate" type="number" min="0" step="0.01" :disabled="!isAdmin"><em>% a year</em></span><small>Credited monthly.</small></label></div>
            </div>
            <div v-if="sect === 'finvry'" class="srow">
              <div class="stx"><b>Disclosure</b><p>Shown beside balances and on account pages, for companies and wealth clients in {{ sc === 'US' ? 'the United States' : 'Nigeria' }}.</p></div><span />
              <div class="ssub plain"><textarea v-model="cfg[sc].disclosure" rows="3" maxlength="1200" :disabled="!isAdmin" placeholder="e.g. Balances are held as USDC with a regulated custodian. They are not bank deposits and are not FDIC insured." aria-label="Disclosure" class="dta" /></div></div>
            <p v-if="!optsFor(sect).length" class="mut spad">Nothing here for {{ sc === 'US' ? 'the United States' : 'Nigeria' }}.</p>
            <p v-else-if="optsFor(sect).some((o) => o.key)" class="mut spad">A switch only works once the provider's keys are set in the server settings.</p>
          </section>
          <WmVaults v-if="sect === 'vaults' && isAdmin" />
          <section v-if="sect === 'accred'" class="ssec">
            <div class="ssh"><h2>Accreditation</h2><p>Aidi serves accredited {{ sc === 'US' ? 'US' : 'Nigerian' }} clients. The sign-up asks how they qualify; staff record the check on each client's page.</p></div>
            <div class="srow">
              <div class="stx"><b>Ask at sign-up</b><p>A step in the sign-up at app.joinaidi.com/aidi: how they qualify, and a confirmation that it is true. Recorded on the client's page.</p></div>
              <label class="tg"><input v-model="cfg[sc].accred_ask" type="checkbox" :disabled="!isAdmin" aria-label="Ask at sign-up"><i /></label></div>
            <div class="srow">
              <div class="stx"><b>Enforce</b><p>When on, no account is made for someone who does not qualify; they see a polite note instead. Leave it off to test the step first: answers are still recorded.</p></div>
              <label class="tg"><input v-model="cfg[sc].accred_enforce" type="checkbox" :disabled="!isAdmin || !cfg[sc].accred_ask" aria-label="Enforce"><i /></label></div>
            <div class="srow">
              <div class="stx"><b>Thresholds</b><p>{{ sc === 'US' ? 'The SEC accredited investor definition is the floor: $1,000,000 net worth not counting the main home, or $200,000 income ($300,000 joint). You can set higher figures, not lower.' : 'SEC Nigeria\'s high-net-worth investor is the floor: investment assets above ₦100,000,000 (counsel to confirm it is current). You can set a higher figure, not lower.' }}</p></div><span />
              <div class="ssub">
                <label class="fld">{{ sc === 'US' ? 'Net worth over' : 'Investment assets over' }}<span class="in"><em>{{ sc === 'US' ? '$' : '₦' }}</em><input v-model.number="cfg[sc].accred_assets" type="number" :min="sc === 'US' ? 1000000 : 100000000" step="1000" :disabled="!isAdmin"></span></label>
                <label v-if="sc === 'US'" class="fld">Income over<span class="in"><em>$</em><input v-model.number="cfg.US.accred_income" type="number" min="200000" step="1000" :disabled="!isAdmin"></span><small>In each of the last two years.</small></label>
                <label v-if="sc === 'US'" class="fld">Joint income over<span class="in"><em>$</em><input v-model.number="cfg.US.accred_joint" type="number" min="300000" step="1000" :disabled="!isAdmin"></span><small>With a spouse or partner.</small></label>
                <label class="fld">House minimum with Aidi<span class="in"><em>{{ sc === 'US' ? '$' : '₦' }}</em><input v-model.number="cfg[sc].house_min" type="number" min="0" step="1000" :disabled="!isAdmin"></span><small>What they plan to invest with Aidi. 0 = not asked.</small></label>
                <label class="fld">Check again every<span class="in"><input v-model.number="cfg[sc].accred_months" type="number" min="1" max="60" :disabled="!isAdmin"><em>months</em></span><small>After staff verify it.</small></label></div></div>
          </section>
          <section v-if="sect === 'pricing'" class="ssec">
            <div class="ssh"><h2>Fees &amp; pricing</h2><p>What {{ sc === 'US' ? 'US' : 'Nigerian' }} clients pay.</p></div>
            <div class="srow">
              <div class="stx"><b>Subscription, self-directed clients</b><p>Typical premium wealth tools charge $30–$100 a month. Suggested: {{ sc === 'US' ? '$49' : '₦25,000' }}.</p>
                <div class="sst"><span class="sdot" :class="(sc === 'US' ? data.providers?.stripe : data.providers?.paystack) ? 'ok' : 'no'"><i />Paid online with {{ sc === 'US' ? 'Stripe' : 'Paystack' }} · {{ (sc === 'US' ? data.providers?.stripe : data.providers?.paystack) ? 'Connected' : 'Keys not set' }}</span></div></div>
              <label class="fld sfix"><span class="in"><em>{{ cfg[sc].currency }}</em><input v-model.number="cfg[sc].subscription" type="number" min="0" :disabled="!isAdmin" aria-label="Subscription"><em>/ month</em></span></label></div>
            <div class="srow">
              <div class="stx"><b>Advisory fee for managed accounts <span class="mut sm">(both countries)</span></b><p>Charged on assets under management; each slice at its own rate, billed quarterly.</p></div><span />
              <div class="ssub tiers"><div v-for="(t, i) in cfg.advisory_tiers" :key="i" class="tier"><span>{{ i === 0 ? 'First' : i === cfg.advisory_tiers.length - 1 ? 'Above that' : 'Next, up to' }}</span><span class="in"><em>$</em><input v-model.number="t.upto" type="number" min="0" :disabled="!isAdmin || i === cfg.advisory_tiers.length - 1" :placeholder="i === cfg.advisory_tiers.length - 1 ? 'no limit' : ''"></span><span>at</span><span class="in"><input v-model.number="t.pct" type="number" min="0" max="5" step="0.05" :disabled="!isAdmin"><em>%</em></span></div></div></div>
          </section>
          <section v-if="sect === 'fortress' && fort" class="ssec">
            <div class="ssh"><h2>Fortress balance sheet</h2><p>The target mix each {{ sc === 'US' ? 'US' : 'Nigerian' }} client's financial review compares against. Must add up to 100%.</p></div>
            <div class="spad2"><div class="frow fhd"><span>Asset</span><span>Target</span><span>Where (example platform)</span></div>
              <div v-for="(x, i) in fort[sc]" :key="sc + i" class="frow"><input v-model="x.label" :disabled="!isAdmin" aria-label="Asset"><span class="in"><input v-model.number="x.pct" type="number" min="0" max="100" :disabled="!isAdmin" aria-label="Target"><em>%</em></span><input v-model="x.where" :disabled="!isAdmin" placeholder="Where (example platform)" aria-label="Where"></div>
              <p class="ftot" :class="{ bad: fortSum !== 100 }">Total {{ fortSum }}%{{ fortSum !== 100 ? ' · must be 100%' : '' }}</p>
              <template v-if="sc === 'US'"><div class="ssub plain"><label class="fld">Company stock guide<span class="cs2"><span class="in"><em>$</em><input v-model.number="fort.company_stock.min" type="number" min="0" :disabled="!isAdmin"></span><span>to</span><span class="in"><em>$</em><input v-model.number="fort.company_stock.max" type="number" min="0" :disabled="!isAdmin"></span></span></label></div>
                <label class="fld">Company stock note<textarea v-model="fort.company_stock.note" rows="2" :disabled="!isAdmin" /></label><label class="fld">Retirement accounts note<textarea v-model="fort.retirement_note" rows="2" :disabled="!isAdmin" /></label></template></div>
          </section>
          <section v-if="sect === 'risk' && rk.cfg" class="ssec">
            <div class="ssh"><h2>Risk levels <span class="mut sm">(both countries)</span></h2><p>Each asset class has a rating. A client's risk level sets the riskiest rating they should hold and how much may be in High or Very high assets. Holdings, the client portal and Secondaries deal flow follow these.</p></div>
            <div class="rkg spad2"><div><b class="rkt">Asset classes</b><div v-for="a in ASSET_CLASSES" :key="a.code" class="rkr"><span>{{ a.label }}</span><select v-model.number="rk.cfg.ratings[a.code]" :disabled="!isAdmin" :aria-label="a.label + ' rating'"><option v-for="n in 5" :key="n" :value="n">{{ n }} · {{ RATING_LABEL[n] }}</option></select></div></div>
              <div><b class="rkt">Client risk levels</b><div v-for="l in RISK_LEVELS" :key="l.code" class="rkr"><span>{{ l.label }}</span><span class="rkl"><select v-model.number="rk.cfg.limits[l.code].max_rating" :disabled="!isAdmin" :aria-label="l.label + ' riskiest rating'"><option v-for="n in 5" :key="n" :value="n">Up to {{ RATING_LABEL[n] }}</option></select><input v-model.number="rk.cfg.limits[l.code].max_high_pct" type="number" min="0" max="100" :disabled="!isAdmin" :aria-label="l.label + ' high-risk limit'"><em>% high</em></span></div></div></div>
            <div v-if="isAdmin" class="sfoot"><span class="mut">{{ rk.msg || 'Risk settings save on their own.' }}</span><button class="btn secondary" type="button" :disabled="rk.busy" @click="saveRisk">Save risk settings</button></div>
          </section>
          <section v-if="sect === 'entities'" class="ssec">
            <div class="ssh"><h2>Operating entities</h2><p>Who runs each product in each country. Add a company when it is formed (for example one set up for a US licence) and assign features to it; no code change is needed. The default for each country is named to its customers and tags new money movements.</p></div>
            <div v-for="e in opEnt" :key="e.id ?? 'new'" class="srow ent">
              <div class="stx"><b>{{ e.name || 'New entity' }}</b><p>{{ e.country === 'US' ? 'United States' : 'Nigeria' }}{{ e.parent ? ' · owned by ' + e.parent : '' }} · {{ e.status === 'active' ? 'Active' : e.status === 'planned' ? 'Planned' : 'Retired' }}{{ e.is_default ? ' · default for its country' : '' }}</p></div><span />
              <div class="ssub">
                <label class="fld">Name<input v-model="e.name" :disabled="!isAdmin"></label>
                <label class="fld">Country<select v-model="e.country" :disabled="!isAdmin"><option value="US">United States</option><option value="NG">Nigeria</option></select></label>
                <label class="fld">Status<select v-model="e.status" :disabled="!isAdmin"><option value="active">Active</option><option value="planned">Planned</option><option value="retired">Retired</option></select></label>
                <label class="fld">Owned by<input v-model="e.parent" :disabled="!isAdmin" placeholder="e.g. Aidi Wealth LLC"></label>
                <div class="fld s2"><span>Runs</span><div class="feats"><label v-for="[k, t] in OP_FEATURES" :key="k"><input type="checkbox" :checked="e.features.includes(k)" :disabled="!isAdmin" @change="e.features = ($event.target as HTMLInputElement).checked ? [...e.features, k] : e.features.filter((x: string) => x !== k)"> {{ t }}</label></div></div>
                <label class="fld"><span><input v-model="e.is_default" type="checkbox" :disabled="!isAdmin || e.status !== 'active'"> Default for {{ e.country === 'US' ? 'the US' : 'Nigeria' }}</span></label>
                <div v-if="isAdmin" class="fld s3 eact"><button class="btn sm" type="button" :disabled="!e.name" @click="saveEntity(e)">Save</button></div>
              </div>
            </div>
            <div v-if="isAdmin" class="sfoot"><span class="mut">{{ entMsg }}</span><button class="btn secondary sm" type="button" @click="opEnt.push({ id: null, name: '', country: sc, parent: '', status: 'planned', is_default: false, features: [] })">Add an entity</button></div>
          </section>
          <section v-if="sect === 'bank'" class="ssec">
            <div class="ssh"><h2>Bank for invoices</h2><p>Printed on advisory fee invoices; clients pay by bank transfer to {{ sc === 'US' ? 'Aidi Wealth LLC' : 'Aidi Technology Limited' }}.</p></div>
            <div class="g3 spad2"><label v-for="[k, l] in (sc === 'US' ? [['bank', 'Bank'], ['account_name', 'Account name'], ['account_number', 'Account number'], ['routing', 'Routing (ACH)'], ['swift', 'Wire / SWIFT'], ['address', 'Bank address']] : [['bank', 'Bank'], ['account_name', 'Account name'], ['account_number', 'Account number'], ['swift', 'SWIFT (for USD)']])" :key="sc + k" class="fld">{{ l }}<input v-model="banks[sc][k]" :disabled="!isAdmin"></label></div>
          </section>
          <div v-if="isAdmin && sect !== 'risk' && sect !== 'vaults'" class="ssave"><span class="mut">{{ sm || (dirty ? 'Changes not saved' : 'Changes apply to new clients, invoices and switches straight away.') }}</span><span class="sb"><button v-if="dirty" class="btn secondary" type="button" @click="discard">Discard</button><button class="btn" type="button" @click="saveSettings()">Save settings</button></span></div>
        </div>
      </div>
    </template>
    <AppModal :open="nc.open" title="Add a wealth client" wide @close="nc.open = false"><div class="fm"><div class="g3"><label>Name *<input v-model="nc.name" maxlength="200" placeholder="Person, family or business"></label><label>Type<select v-model="nc.kind"><option value="individual">Individual</option><option value="family">Family</option><option value="business">Business</option></select></label><label>Tag<input v-model="nc.tag" maxlength="60" placeholder="One name to group them"></label>
        <label>Country<select v-model="nc.country"><option value="US">United States (Aidi Wealth LLC)</option><option value="NG">Nigeria (Aidi Technology Limited)</option></select></label><label>Service<select v-model="nc.model"><option value="advisor">Adviser-connected</option><option value="self_directed">Self-directed (subscription)</option><option value="managed">Managed (advisory fee)</option></select></label><span />
        <label>Risk level<select v-model="nc.risk_profile"><option value="">Let the client choose when they sign in</option><option v-for="l in RISK_LEVELS" :key="l.code" :value="l.code">{{ l.label }}</option></select></label><label>Main contact<input v-model="nc.contact_name"></label><label>Email<input v-model="nc.email" type="email"></label><label>Phone<input v-model="nc.phone"></label></div><p v-if="nc.msg" class="error">{{ nc.msg }}</p></div>
      <template #foot><button class="btn secondary" @click="nc.open = false">Cancel</button><button class="btn" :disabled="!nc.name" @click="addClient">Add client</button></template></AppModal>
  </section>
</template>
<style scoped>
.needs h3 { margin: 0 0 6px; font-size: 15px; } .needs .lk { color: var(--c-blue-deep); text-decoration: none; font-size: 13px; white-space: nowrap; }
.rkg { display: grid; grid-template-columns: 1fr 1.2fr; gap: 24px; margin-top: 10px; } .rkt { display: block; font-size: 12px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--c-muted); margin-bottom: 6px; } .rkr { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 5px 0; border-bottom: 1px solid var(--c-rule); font-size: 13.5px; } .rkr select, .rkr input { font: inherit; font-size: 13px; padding: 5px 7px; border: 1px solid var(--c-rule-strong); background: #fff; } .rkl { display: flex; gap: 6px; align-items: center; } .rkl input { width: 64px; } .rkl em { font-style: normal; font-size: 12px; color: var(--c-muted); } .s.rw { display: block; color: var(--c-warn); }
@media (max-width: 800px) { .rkg { grid-template-columns: 1fr; } }
.hd { display: flex; justify-content: space-between; align-items: flex-end; } .hd h1 { margin: 0; } .sub { display: flex; gap: 4px; background: var(--c-paper-2); padding: 4px; margin: 14px 0; width: fit-content; max-width: 100%; overflow-x: auto; } .sub button { background: none; border: 0; padding: 8px 14px; font: inherit; font-size: 14px; cursor: pointer; white-space: nowrap; } .sub .on { background: #fff; font-weight: 600; box-shadow: 0 1px 3px rgba(12,26,46,.08); }
.kp { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 12px; } .k { background: #fff; border: 1px solid var(--c-rule); padding: 12px 14px; display: flex; flex-direction: column; gap: 3px; } .k span { font-size: 12.5px; color: var(--c-muted); } .k b { font-size: 22px; } .k em { font-style: normal; font-size: 12px; color: var(--c-muted); } .k em.up { color: var(--c-ok); } .k em.dn { color: var(--c-danger); }
.spot .sr { display: flex; gap: 8px; } .spot label { display: flex; flex-direction: column; font-size: 12px; color: var(--c-muted); } .spot input { width: 110px; font: inherit; font-size: 13.5px; padding: 5px 7px; border: 1px solid var(--c-rule-strong); } .spot .btn { align-self: flex-start; margin-top: 4px; }
.two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; } .two h3, .ch h3 { margin: 0; font-size: 15px; } .rw { display: flex; justify-content: space-between; padding: 7px 0; border-top: 1px solid var(--c-rule); font-size: 13.5px; } .mut { color: var(--c-muted); font-size: 13px; } .pad { padding: 14px; margin: 0; }
.note { display: flex; flex-direction: column; gap: 4px; margin-top: 12px; font-size: 13.5px; } .flt { display: flex; gap: 6px; margin-bottom: 10px; } .flt button { background: #fff; border: 1px solid var(--c-rule); padding: 6px 12px; font: inherit; font-size: 13px; cursor: pointer; } .flt .on { border-color: var(--c-blue-deep); color: var(--c-blue-deep); font-weight: 600; }
.tc { padding: 0; overflow-x: auto; margin-bottom: 12px; } .ch { display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; } .table { width: 100%; border-collapse: collapse; font-size: 13.5px; } .table th { text-align: left; padding: 10px 14px; white-space: nowrap; } .table td { padding: 11px 14px; border-bottom: 1px solid var(--c-rule); vertical-align: top; } .n { text-align: right; white-space: nowrap; } .s { display: block; font-size: 12.5px; color: var(--c-muted); }
td a { color: inherit; text-decoration: none; } .lk { background: none; border: 0; color: var(--c-blue-deep); cursor: pointer; font: inherit; font-size: 12.5px; padding: 0; } .st { font-size: 12px; padding: 2px 8px; background: var(--c-paper-2); text-transform: capitalize; } .st.verified, .st.paid { background: rgba(29,90,134,.1); color: var(--c-ok); } .st.failed { background: rgba(180,35,24,.07); color: var(--c-danger); } .st.pending, .st.due { background: rgba(181,71,8,.09); color: var(--c-warn); }
.fm, .fm * { box-sizing: border-box; } .fm { display: flex; flex-direction: column; gap: 10px; } .g3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; } .g2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 8px; } label { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: var(--c-muted); } .fm input, .fm select, .fm textarea, .g2 input, .g2 select { font: inherit; font-size: 14px; padding: 7px 9px; border: 1px solid var(--c-rule-strong); background: #fff; width: 100%; min-width: 0; }
.sg { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; margin-bottom: 12px; } .sg h3 { margin: 0 0 8px; font-size: 15px; } .sw { flex-direction: row; align-items: center; gap: 8px; font-size: 13.5px; color: var(--c-ink); padding: 3px 0; } .sw input { width: auto; }
.tier { display: flex; gap: 8px; align-items: center; margin: 6px 0; font-size: 13.5px; } .tier input { width: 140px; font: inherit; padding: 6px 8px; border: 1px solid var(--c-rule-strong); } .acts2 { display: flex; gap: 10px; align-items: center; margin-top: 12px; } .error { color: var(--c-danger); }
@media (max-width: 900px) { .two, .sg, .g3 { grid-template-columns: 1fr; } }
.cset { display: flex; flex-direction: column; gap: 12px; } .ctab { display: grid; grid-template-columns: 1fr 1fr; gap: 0; border: 1px solid var(--c-rule); background: #fff; max-width: 560px; }
.ctab button { background: none; border: 0; padding: 12px 16px; text-align: left; cursor: pointer; font: inherit; display: flex; flex-direction: column; gap: 2px; border-bottom: 3px solid transparent; } .ctab button b { font-size: 14.5px; } .ctab button span { font-size: 12px; color: var(--c-muted); } .ctab button.on { border-bottom-color: var(--c-blue-deep); background: var(--c-signal-soft); }
.note { margin: -4px 0 0; } .blk h3 { margin: 0 0 6px; font-size: 15px; } .blk.dim { opacity: .75; } .sm { font-size: 12px; font-weight: 400; }
.opt { display: flex; flex-direction: row !important; justify-content: space-between; align-items: center !important; gap: 16px; padding: 12px 0; border-top: 1px solid var(--c-rule); cursor: pointer; color: var(--c-ink) !important; text-align: left; } .opt .tx { align-items: flex-start; } .opt .tx { display: flex; flex-direction: column; gap: 3px; } .opt .tx b { font-size: 14px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; } .opt .tx em { font-style: normal; font-size: 12.5px; color: var(--c-muted); max-width: 640px; }
.lic { font-style: normal; font-size: 11px; font-weight: 500; padding: 1px 7px; background: rgba(181,71,8,.09); color: var(--c-warn); } .ks { font-style: normal; font-size: 11px; font-weight: 500; padding: 1px 7px; background: var(--c-paper-2); color: var(--c-muted); } .ks.ok { background: rgba(29,90,134,.1); color: var(--c-ok); }
.tg { position: relative; flex: none; width: 40px; height: 22px; } .tg input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; z-index: 1; } .tg i { position: absolute; inset: 0; background: #cfd4da; border-radius: 0; transition: background .15s; } .tg i::after { content: ''; position: absolute; left: 3px; top: 3px; width: 16px; height: 16px; border-radius: 0; background: #fff; transition: transform .15s; box-shadow: 0 1px 2px rgba(0,0,0,.2); } .tg input:checked + i { background: var(--c-blue-deep); } .tg input:checked + i::after { transform: translateX(18px); } .tg input:disabled + i { opacity: .5; }
.rates3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; } .rates3 .in { min-width: 0; }
.fld { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: var(--c-muted); margin-top: 10px; } .fld input, .fld select { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); background: #fff; color: var(--c-ink); } .fld small { font-size: 12px; } .ro { font-size: 14px; color: var(--c-ink); display: flex; gap: 8px; align-items: center; }
.in { display: flex; align-items: center; border: 1px solid var(--c-rule-strong); background: #fff; } .in em { font-style: normal; font-size: 13px; color: var(--c-muted); padding: 0 8px; } .in input { border: 0 !important; flex: 1; min-width: 0; outline: none; padding: 8px 6px; font: inherit; font-size: 14px; }
.two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; } .g3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.tier { display: grid; grid-template-columns: 110px 200px 30px 120px; gap: 8px; align-items: center; margin: 8px 0; font-size: 13.5px; } .tier .in input { width: 100%; }
.savebar { position: sticky; bottom: 0; display: flex; justify-content: space-between; align-items: center; gap: 12px; background: #fff; border: 1px solid var(--c-rule); padding: 10px 14px; margin-top: 12px; box-shadow: 0 -4px 12px rgba(12,26,46,.05); }
@media (max-width: 900px) { .two, .g3 { grid-template-columns: 1fr; } .tier { grid-template-columns: 1fr 1fr; } }
.frow { display: grid; grid-template-columns: 2fr 120px 1.5fr; gap: 8px; margin: 6px 0; } .frow > input { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); } .bad { color: var(--c-danger) !important; } .cs2 { display: flex; gap: 8px; align-items: center; } .cs2 .in { width: 160px; } .fld textarea { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); }
/* Settings: menu + sections */
.slay { display: grid; grid-template-columns: 236px minmax(0, 1fr); gap: 20px; align-items: start; }
.sside { background: #fff; border: 1px solid var(--c-rule); position: sticky; top: 12px; }
.sside .ctab { max-width: none; border: 0; border-bottom: 1px solid var(--c-rule); } .sside .ctab button { padding: 11px 14px; border-bottom-width: 2px; } .sside .ctab button + button { border-left: 1px solid var(--c-rule); } .sside .ctab button.on { background: #f3f8fc; border-bottom-color: #9dbfdc; } .sside .ctab button b { font-size: 13.5px; } .sside .ctab button span { font-size: 11px; }
.snav { display: flex; flex-direction: column; padding: 6px 0 10px; } .snav h6 { margin: 12px 14px 4px; font-size: 10.5px; letter-spacing: .07em; text-transform: uppercase; color: var(--c-muted); font-weight: 600; }
.snav button { display: flex; justify-content: space-between; align-items: center; gap: 8px; background: none; border: 0; padding: 8px 14px; font: inherit; font-size: 13.5px; color: var(--c-ink-soft); cursor: pointer; text-align: left; } .snav button:hover { background: #fafaf8; } .snav button.on { background: #f3f8fc; color: var(--c-ink); font-weight: 600; }
.snav em { font-style: normal; font-size: 11.5px; color: var(--c-muted); font-weight: 400; } .snav em.w { color: #a5620f; }
.smain { display: flex; flex-direction: column; gap: 16px; min-width: 0; } .snote { margin: 0; font-size: 12.5px; }
.ssum { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); background: #fff; border: 1px solid var(--c-rule); } .ssum > div { padding: 16px 20px; display: flex; flex-direction: column; gap: 2px; } .ssum > div + div { border-left: 1px solid var(--c-rule); } .ssum span { font-size: 12px; color: var(--c-muted); } .ssum b { font-size: 22px; font-weight: 600; line-height: 30px; } .ssum em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.ssec { background: #fff; border: 1px solid var(--c-rule); } .ssh { padding: 18px 22px 14px; border-bottom: 1px solid var(--c-rule); } .ssh h2 { margin: 0; font-size: 17px; } .ssh p { margin: 4px 0 0; font-size: 12.5px; color: var(--c-muted); max-width: 720px; }
.srow { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px 20px; padding: 16px 22px; border-top: 1px solid var(--c-rule); align-items: start; } .ssh + .srow { border-top: 0; } .srow.dflt { background: #fafaf8; }
.stx b { font-size: 14px; } .stx p { margin: 3px 0 0; font-size: 12.5px; color: var(--c-muted); max-width: 640px; }
.sst { display: flex; gap: 12px; margin-top: 6px; flex-wrap: wrap; } .sdot { font-size: 11.5px; color: var(--c-muted); display: inline-flex; align-items: center; gap: 5px; } .sdot i { width: 6px; height: 6px; border-radius: 50%; display: inline-block; } .sdot.ok i { background: #2e7d4f; } .sdot.no i { background: #c98a1a; } .sdot.no { color: #a5620f; } .sdot.lic { background: none; padding: 0; color: var(--c-muted); font-size: 11.5px; font-weight: 400; } .sdot.lic i { background: #9aa1a9; }
.srow > .tg { margin-top: 2px; }
.ssub { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 16px; padding: 4px 16px 16px; background: #fafaf8; border: 1px solid var(--c-rule); margin-top: 6px; } .ssub .s2 { grid-column: span 2; } .ssub.plain { background: none; border: 0; padding: 0; margin: 0; display: block; }
.ssub.tiers { display: block; padding: 10px 16px; } .ssub .fld .ro { font-size: 14px; padding: 8px 0; }
.r3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border: 1px solid var(--c-rule-strong); background: #fff; } .r3 label { display: flex; flex-direction: column; padding: 5px 10px; } .r3 label + label { border-left: 1px solid var(--c-rule-strong); } .r3 small { font-size: 11px; } .r3 input { border: 0 !important; padding: 2px 0 !important; font-weight: 600; outline: none; min-width: 0; }
.sfix { margin-top: 0; width: 220px; } .feats { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 13px; padding-top: 6px; } .feats label { display: flex; gap: 6px; align-items: center; } .ssub .s3 { grid-column: 1 / -1; } .eact { display: flex; justify-content: flex-end; } .dta { width: 100%; font: inherit; font-size: 13.5px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); resize: vertical; }
.spad { padding: 0 22px 16px; margin: 0; font-size: 12px; } .spad2 { padding: 16px 22px; } .fhd { font-size: 11px; color: var(--c-muted); text-transform: uppercase; letter-spacing: .05em; margin-bottom: 2px; } .ftot { margin: 8px 0 0; font-size: 12.5px; color: var(--c-muted); text-align: right; }
.sfoot { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 22px; border-top: 1px solid var(--c-rule); }
.ssave { position: sticky; bottom: 0; display: flex; justify-content: space-between; align-items: center; gap: 12px; background: #fff; border: 1px solid var(--c-rule); padding: 12px 22px; box-shadow: 0 -4px 12px rgba(12,26,46,.05); z-index: 2; } .ssave .sb { display: flex; gap: 8px; }
@media (max-width: 900px) { .slay { grid-template-columns: 1fr; } .sside { position: static; } .ssum { grid-template-columns: 1fr 1fr; } .ssum > div:nth-child(3) { border-left: 0; } .ssub { grid-template-columns: 1fr; } .ssub .s2 { grid-column: auto; } }
.ssub.mpr { display: flex; gap: 12px; border: 0; padding: 0; margin: 0; }
</style>
