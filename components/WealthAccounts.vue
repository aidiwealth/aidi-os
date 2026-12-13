<script setup lang="ts">
// A wealth client's accounts, the way a money app shows them: one balance across every account with quick actions, then
// a tab for each kind of account. Overview: what is set up, the active accounts as cards, value over time and activity.
// Aidi investing (where they buy and sell with us), Banks (where money comes from and goes back to), Accounts elsewhere
// (brokerages connected through Plaid, read-only, or entered by hand) and Stablecoins (USDT and USDC in custody).
// Used on the client's portal and on the staff client page; staff see provider names, clients don't.
const props = defineProps<{ s: Record<string, any>; inv?: Record<string, any> | null; staff?: boolean; canLinkBank?: boolean; canBroker?: boolean; preview?: boolean; panelApi?: string | null; panelStaff?: boolean; clientId?: string; compact?: boolean }>()
const emit = defineEmits<{ linkBank: []; add: [firm: string]; edit: [a: Record<string, any>]; refresh: [] }>()
const COINS = ['USDT', 'USDC']
const isCoin = (c: string) => COINS.includes(c)
function fmt(v: number | string | null | undefined, c = 'USD', dp = 0) {
  if (v == null || v === '') return '—'
  const n = Number(v)
  if (isCoin(c)) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + c
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: c, minimumFractionDigits: dp, maximumFractionDigits: dp }).format(n) } catch { return n.toLocaleString('en-US') + ' ' + c }
}
const when = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '')
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const initials = (s: string | null) => (s ?? 'B').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

// Tabs (remembered in this browser).
type Tab = 'ov' | 'inv' | 'bnk' | 'els' | 'stb'
const tab = ref<Tab>('ov')
onMounted(() => { try { const t = localStorage.getItem('wm_acc_tab') as Tab | null; if (t && ['ov', 'inv', 'bnk', 'els', 'stb'].includes(t)) tab.value = t } catch { /* private mode */ } })
function open(t: Tab, anchor?: string) { tab.value = t; try { localStorage.setItem('wm_acc_tab', t) } catch { /* private mode */ } if (anchor) nextTick(() => setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)) }

// What there is.
const banks = computed(() => { const seen = new Set<string>(); return [...(props.s.banks ?? []), ...(props.s.linked_banks ?? [])].filter((b: Record<string, any>) => !seen.has(b.id) && !!seen.add(b.id)) as Record<string, any>[] })
const debt = (b: Record<string, any>) => ['credit', 'loan'].includes(String(b.type))
const al = computed(() => (props.inv?.enabled?.alpaca ? props.inv.alpaca ?? {} : null))
const alOpen = computed(() => !!al.value?.account?.external_id)
const alStatus = computed(() => String(al.value?.status ?? al.value?.account?.status ?? '').toUpperCase())
const alReady = computed(() => ['APPROVED', 'ACTIVE'].includes(alStatus.value))
const fin = computed(() => (props.inv?.enabled?.fincra ? props.inv.fincra ?? null : null))
const st = computed(() => props.inv?.stable ?? null)
const links = computed(() => (props.s.brokerages ?? []) as Record<string, any>[])
const manual = computed(() => (props.s.accounts ?? []) as Record<string, any>[])
type Kind = 'Retirement' | 'Taxable' | 'Crypto'
const kindOf = (a: Record<string, any>): Kind => { const t = ((a.subtype ?? a.kind ?? '') + ' ' + (a.name ?? '')).toLowerCase(); return /crypto/.test(t) ? 'Crypto' : /401|403|457|ira|roth|sep|pension|retire|529/.test(t) ? 'Retirement' : 'Taxable' }
// Accounts elsewhere, one row per account: connected (Plaid) first, then entered by hand.
const elsewhere = computed(() => [
  ...links.value.flatMap((l) => ((l.accounts ?? []) as Record<string, any>[]).map((a) => ({ key: l.id + a.account_id, link: l, inst: l.institution ?? 'Brokerage', name: String(a.name ?? '').replace(/\s*[·•]{1,2}\s*(\d{3,4})$/, ' ··$1'), kind: kindOf(a), value: Number(a.balance ?? 0), cur: a.currency ?? 'USD', live: l.status !== 'error', manual: null as Record<string, any> | null }))),
  ...links.value.filter((l) => !(l.accounts ?? []).length).map((l) => ({ key: l.id, link: l, inst: l.institution ?? 'Brokerage', name: 'Balances arrive once the firm sends them', kind: 'Taxable' as Kind, value: 0, cur: 'USD', live: l.status !== 'error', manual: null })),
  ...manual.value.map((a) => ({ key: 'm' + a.id, link: null as Record<string, any> | null, inst: a.institution, name: (a.name ? a.name + ' · ' : '') + (({ brokerage: 'Investment account', retirement: 'Retirement', crypto: 'Crypto', savings: 'Savings', bank: 'Bank', other: 'Other' } as Record<string, string>)[a.kind] ?? a.kind), kind: kindOf(a), value: Number(a.balance), cur: a.currency, live: true, manual: a }))
])
const elsUsd = computed(() => elsewhere.value.filter((e) => e.cur === 'USD'))
const elsSplit = computed(() => (['Retirement', 'Taxable', 'Crypto'] as Kind[]).map((k) => ({ k, v: elsUsd.value.filter((e) => e.kind === k).reduce((s, e) => s + e.value, 0) })))
const elsTotal = computed(() => elsUsd.value.reduce((s, e) => s + e.value, 0))
const firms = computed(() => new Set(elsewhere.value.map((e) => e.inst)).size)

// Cards for the overview (every live account) and the Banks tab.
interface Card { key: string; kind: 'bank' | 'debt' | 'broker' | 'invest' | 'wallet' | 'coin' | 'manual'; top: string; mask?: string; title: string; value: number | null; cur: string; foot: string; live?: boolean; warn?: boolean; tab: Tab }
const bankCards = computed<Card[]>(() => banks.value.map((b) => ({ key: 'b' + b.id, kind: debt(b) ? 'debt' : 'bank', top: b.institution ?? 'Bank', mask: b.mask ?? '', title: b.name + (b.subtype ? ' · ' + b.subtype : ''), value: b.current == null ? null : Number(b.current), cur: b.currency ?? 'USD', foot: debt(b) ? 'Owed' : 'Live', live: !debt(b), tab: 'bnk' })))
const investCards = computed<Card[]>(() => {
  const out: Card[] = []
  if (al.value && alOpen.value) out.push({ key: 'alp', kind: 'invest', top: 'Aidi investing', mask: String(al.value.account?.detail?.account_number ?? '').slice(-4), title: props.staff ? 'Alpaca · stocks, ETFs and crypto' : 'Stocks, ETFs and crypto', value: al.value.trading ? Number(al.value.trading.equity) : null, cur: 'USD',
    foot: alReady.value ? (al.value.trading ? fmt(al.value.trading.cash) + ' ready to invest' : 'Open') : alStatus.value === 'ACTION_REQUIRED' ? 'Needs information' : alStatus.value === 'REJECTED' ? 'Not approved' : 'Being checked', tab: 'inv' })
  if (fin.value) for (const c of (fin.value.currencies ?? []) as string[]) {
    const va = ((fin.value.accounts ?? []) as Record<string, any>[]).find((x) => x.currency === c && x.account?.accountNumber)
    out.push({ key: 'w' + c, kind: 'wallet', top: c + ' wallet', mask: va ? String(va.account.accountNumber).slice(-4) : '', title: va ? (va.account.bankName ?? '') + (props.staff ? ' · ' + (fin.value.provider === 'nomba' ? 'Nomba' : 'Fincra') : '') : 'No account number yet', value: Number(fin.value.balances?.[c]?.balance ?? 0), cur: c,
      foot: fin.value.balances?.[c]?.pending ? fmt(fin.value.balances[c].pending, c) + ' on its way out' : 'Available', tab: 'inv' })
  }
  return out
})
const coins = computed(() => (st.value ? COINS.map((c) => ({ c, nets: ((st.value.networks ?? []) as Record<string, any>[]).filter((n) => n.asset === c).map((n) => cap(n.network)), v: Number(st.value.balances?.[c] ?? 0) })).filter((x) => x.nets.length || x.v) : []))
const cards = computed<Card[]>(() => [
  ...investCards.value, ...bankCards.value,
  ...links.value.map((l) => ({ key: 'k' + l.id, kind: 'broker' as const, top: l.institution ?? 'Brokerage', mask: (l.accounts ?? []).length > 1 ? (l.accounts ?? []).length + ' accounts' : String((l.accounts ?? [])[0]?.name ?? '').match(/(\d{3,4})$/)?.[1] ?? '', title: [...new Set(((l.accounts ?? []) as Record<string, any>[]).map(kindOf))].join(', ') || 'Brokerage', value: ((l.accounts ?? []) as Record<string, any>[]).reduce((t, a) => t + Number(a.balance ?? 0), 0), cur: 'USD', foot: l.status === 'error' ? 'Sign in again' : 'Live' + (props.staff ? ' · Plaid' : ''), live: l.status !== 'error', warn: l.status === 'error', tab: 'els' as Tab })),
  ...manual.value.map((a) => ({ key: 'm' + a.id, kind: 'manual' as const, top: a.institution, title: a.name || 'Entered by hand', value: Number(a.balance), cur: a.currency, foot: 'As of ' + when(a.as_of), tab: 'els' as Tab })),
  ...coins.value.filter((x) => x.v > 0).map((x) => ({ key: 'c' + x.c, kind: 'coin' as const, top: x.c, mask: x.nets.join(' · '), title: 'Stablecoin', value: x.v, cur: x.c, foot: '≈ ' + fmt(x.v, 'USD', 2), tab: 'stb' as Tab }))
])
// One balance, in dollars (stablecoins at $1); naira on its own line.
const areas = computed(() => {
  const usd = (cs: Card[]) => cs.filter((c) => c.value != null && (c.cur === 'USD' || isCoin(c.cur))).reduce((s, c) => s + (c.value ?? 0), 0)
  return [
    { l: 'Investing', cls: 'a1', v: usd(investCards.value) },
    { l: 'Banks', cls: 'a2', v: usd(bankCards.value.filter((c) => c.kind === 'bank')) },
    { l: 'Elsewhere', cls: 'a3', v: elsTotal.value },
    { l: 'Stablecoins', cls: 'a4', v: coins.value.reduce((s, x) => s + x.v, 0) }
  ]
})
const totalUsd = computed(() => areas.value.reduce((s, a) => s + a.v, 0))
const otherCur = computed(() => {
  const t: Record<string, number> = {}
  for (const c of [...investCards.value, ...bankCards.value.filter((x) => x.kind === 'bank')]) if (c.value != null && c.cur !== 'USD' && !isCoin(c.cur)) t[c.cur] = (t[c.cur] ?? 0) + c.value
  for (const e of elsewhere.value) if (e.cur !== 'USD') t[e.cur] = (t[e.cur] ?? 0) + e.value
  return Object.entries(t).filter(([, v]) => v)
})
const empty = computed(() => !cards.value.length && !elsewhere.value.length)
const counts = computed<Record<Tab, number>>(() => ({ ov: 0, inv: investCards.value.length, bnk: banks.value.length, els: elsewhere.value.length, stb: coins.value.filter((x) => x.v > 0).length }))

// Getting set up: the steps this account can take, each done or not.
const steps = computed(() => {
  const s: { t: string; sub: string; done: boolean; tab: Tab }[] = []
  if (al.value) s.push({ t: props.staff ? 'Investing account opened' : 'Open your investing account', sub: alOpen.value ? 'Done' : 'About 5 minutes', done: alOpen.value, tab: 'inv' })
  else if (fin.value) s.push({ t: props.staff ? 'Wallet account number' : 'Get your account number', sub: 'Add money by bank transfer', done: investCards.value.some((c) => c.mask), tab: 'inv' })
  s.push({ t: props.staff ? 'Bank linked' : 'Link your bank', sub: 'Read-only, live balances', done: banks.value.length > 0, tab: 'bnk' })
  s.push({ t: props.staff ? 'Accounts elsewhere added' : 'Connect accounts elsewhere', sub: 'Schwab, Robinhood, Fidelity…', done: elsewhere.value.length > 0, tab: 'els' })
  if (st.value?.deposits || st.value?.convert) s.push({ t: props.staff ? 'Stablecoin address' : 'Get a stablecoin address', sub: 'USDT and USDC', done: ((st.value.networks ?? []) as Record<string, any>[]).some((n) => n.address) || coins.value.some((x) => x.v > 0), tab: 'stb' })
  return s
})
const setupDone = computed(() => steps.value.every((x) => x.done))

// Quick actions, only those this account can do.
const ICON: Record<string, string> = {
  plus: '<path d="M12 5v14M5 12h14"/>', up: '<path d="M7 17 17 7M9 7h8v8"/>', down: '<path d="M17 7 7 17M15 17H7V9"/>', swap: '<path d="M7 7h11l-3-3M17 17H6l3 3"/>',
  chart: '<path d="M4 19h16M6 15l4-4 3 3 5-6"/>', bank: '<path d="M4 10h16L12 5 4 10zM6 10v7M10 10v7M14 10v7M18 10v7M4 19h16"/>', grid: '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>',
  box: '<rect x="4" y="5" width="16" height="14"/><path d="M4 10h16M9 10v9"/>', coin: '<circle cx="12" cy="12" r="8"/><path d="M8.5 8.5h7M12 8.5v8"/>', link: '<path d="M10 14 21 3M15 3h6v6M21 14v7H3V3h7"/>', flow: '<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>'
}
const actions = computed(() => {
  const a: { l: string; ic: string; f: () => void; off?: boolean }[] = []
  if (props.staff) return [{ l: 'Add an account', ic: 'plus', f: () => emit('add', '') }]
  if (al.value) a.push({ l: 'Add money', ic: 'plus', f: () => open('inv', 'inv-money'), off: !alReady.value }, { l: 'Invest', ic: 'chart', f: () => open('inv', 'inv-order'), off: !alReady.value })
  else if (fin.value) a.push({ l: 'Add money', ic: 'plus', f: () => open('inv', 'inv-wallet') }, { l: 'Withdraw', ic: 'up', f: () => open('inv', 'inv-wallet') })
  if (st.value?.deposits) a.push({ l: 'Send', ic: 'up', f: () => open('stb'), off: !coins.value.some((x) => x.v > 0) }, { l: 'Receive', ic: 'down', f: () => open('stb') })
  if (st.value?.convert) a.push({ l: 'Convert', ic: 'swap', f: () => open('stb') })
  if (props.canLinkBank && !banks.value.length) a.push({ l: 'Link a bank', ic: 'bank', f: () => emit('linkBank') })
  return a.slice(0, 5)
})

// Value over time: net worth at each month end (the summary's history).
const hist = computed(() => ((props.s.history ?? []) as { m: string; v: string }[]).map((h) => ({ m: h.m, v: Number(h.v) })).slice(-12))
const chart = computed(() => {
  const h = hist.value
  if (h.length < 2) return null
  const lo = Math.min(...h.map((x) => x.v)), hi = Math.max(...h.map((x) => x.v)), span = Math.max(hi - lo, hi * 0.02, 1)
  const y = (v: number) => 160 - ((v - (lo - span * 0.1)) / (span * 1.2)) * 140
  const pts = h.map((x, i) => [(i / (h.length - 1)) * 600, y(x.v)] as const)
  const line = pts.map(([x, yy], i) => (i ? 'L' : 'M') + x.toFixed(1) + ' ' + yy.toFixed(1)).join(' ')
  const lab = (m: string) => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
  return { line, area: line + ' L600 180 L0 180 Z', first: lab(h[0]!.m), last: lab(h[h.length - 1]!.m), mid: lab(h[Math.floor(h.length / 2)]!.m), change: h[h.length - 1]!.v - h[0]!.v }
})

// Activity: wallet and stablecoin movements, conversions, and the investing account's transfers and orders.
interface Row { key: string; at: string; title: string; sub: string; amount: number; cur: string; sign: 1 | -1 | 0; state: '' | 'pending' | 'failed'; icon: string }
const activity = computed<Row[]>(() => {
  const out: Row[] = [], seen = new Set<string>()
  const state = (s: string): Row['state'] => (/^(requested|pending|processing|new|queued|accepted|approved|pending_new|partially_filled|sent)$/i.test(s) ? 'pending' : /^(rejected|failed|canceled|cancelled|returned|expired|refunded)$/i.test(s) ? 'failed' : '')
  for (const t of [...((fin.value?.txns ?? []) as Record<string, any>[]), ...((st.value?.txns ?? []) as Record<string, any>[])]) {
    if (seen.has(t.id)) continue
    seen.add(t.id)
    const d = (t.detail ?? {}) as Record<string, any>, cur = String(t.currency), amt = Number(t.amount)
    if (d.conversion) { if (t.kind !== 'deposit') continue; out.push({ key: t.id, at: t.created_at, title: 'Converted ' + (d.pay?.currency ?? '') + ' to ' + cur, sub: d.pay ? fmt(d.pay.amount, d.pay.currency) + ' at ' + Number(d.rate ?? 0).toLocaleString('en-US') : 'Conversion', amount: amt, cur, sign: 1, state: state(t.status), icon: 'swap' }); continue }
    const crypto = isCoin(cur), out1 = t.kind === 'withdrawal' || t.kind === 'fee'
    const title = t.kind === 'fee' ? 'Fee' : crypto ? (out1 ? 'Sent ' : 'Received ') + cur : out1 ? 'Withdrawal to bank' : 'Added money'
    const sub = crypto ? cap(String(d.network ?? d.crypto?.network ?? '')) + (d.crypto?.address ? ' · to …' + String(d.crypto.address).slice(-6) : '') : d.bank?.account_name ?? d.account_name ?? (out1 ? 'Bank transfer' : 'Bank transfer in')
    out.push({ key: t.id, at: t.created_at, title, sub: sub || (crypto ? 'Stablecoin' : ''), amount: amt, cur, sign: out1 ? -1 : 1, state: state(t.status), icon: out1 ? 'up' : 'down' })
  }
  for (const t of (al.value?.transfers ?? []) as Record<string, any>[]) out.push({ key: 'at' + t.id, at: t.created_at, title: t.direction === 'INCOMING' ? 'Added money' : 'Withdrawal to bank', sub: 'Investing account', amount: Number(t.amount), cur: 'USD', sign: t.direction === 'INCOMING' ? 1 : -1, state: state(String(t.status)), icon: t.direction === 'INCOMING' ? 'down' : 'up' })
  for (const o of (al.value?.orders ?? []) as Record<string, any>[]) {
    const v = Number(o.notional ?? 0) || Number(o.filled_qty ?? o.qty ?? 0) * Number(o.filled_avg_price ?? 0)
    out.push({ key: 'ao' + o.id, at: o.submitted_at ?? o.created_at, title: (o.side === 'sell' ? 'Sold ' : 'Bought ') + o.symbol, sub: o.filled_qty ? Number(o.filled_qty) + ' at ' + fmt(o.filled_avg_price, 'USD', 2) : o.qty ? Number(o.qty) + ' shares' : 'Order', amount: v, cur: 'USD', sign: 0, state: state(String(o.status)), icon: 'chart' })
  }
  return out.filter((r) => r.at).sort((a, b) => String(b.at).localeCompare(String(a.at)))
})
const more = ref(false)
const shown = computed(() => activity.value.slice(0, more.value ? 60 : 6))
const day = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: new Date(d).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })

// Connect a brokerage (Plaid, read-only), or sign in again to one that needs it.
const busy = ref(''), msg = ref(''), ok = ref('')
const errOf = (e: unknown, d: string) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? d
function loadPlaid(): Promise<void> {
  return new Promise((res, rej) => {
    if ((window as unknown as { Plaid?: unknown }).Plaid) return res()
    const sc = document.createElement('script'); sc.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js'; sc.onload = () => res(); sc.onerror = () => rej(new Error('load')); document.head.appendChild(sc)
  })
}
async function connect(link?: Record<string, any>) {
  if (props.preview) { msg.value = 'Preview only.'; return }
  msg.value = ''; ok.value = ''; busy.value = link ? link.id : 'new'
  try {
    await loadPlaid()
    const r = props.staff ? await $fetch<{ link_token: string }>('/api/brokerages/link-token', { method: 'POST', body: link ? { link: link.id } : {} }) : await $fetch<{ link_token: string }>('/api/w/brokerages', { method: 'POST', body: { action: 'token', link: link?.id } })
    ;(window as unknown as { Plaid: { create: (o: Record<string, unknown>) => { open: () => void } } }).Plaid.create({
      token: r.link_token,
      onSuccess: async (public_token: string, meta: { institution?: { name?: string } }) => {
        try {
          if (link) { if (props.staff) await $fetch('/api/brokerages/' + link.id, { method: 'POST', body: { action: 'sync' } }); else await $fetch('/api/w/brokerages', { method: 'POST', body: { action: 'sync', link: link.id } }); ok.value = (link.institution ?? 'The brokerage') + ' is reconnected.' }
          else { const x = props.staff ? await $fetch<{ note?: string | null }>('/api/brokerages/exchange', { method: 'POST', body: { public_token, institution: meta.institution?.name, wm_client_id: props.clientId } }) : await $fetch<{ note?: string | null }>('/api/w/brokerages', { method: 'POST', body: { action: 'exchange', public_token, institution: meta.institution?.name } }); ok.value = x.note ?? (meta.institution?.name ?? 'The brokerage') + ' is connected.' }
          emit('refresh')
        } catch (e) { msg.value = errOf(e, 'Could not finish connecting.') } finally { busy.value = '' }
      },
      onExit: () => { busy.value = '' }
    }).open()
  } catch (e) { msg.value = errOf(e, 'Could not start connecting.'); busy.value = '' }
}
const TABS: [Tab, string, string][] = [['ov', 'Overview', 'grid'], ['inv', 'Aidi investing', 'chart'], ['bnk', 'Banks', 'bank'], ['els', 'Accounts elsewhere', 'box'], ['stb', 'Stablecoins', 'coin']]
</script>
<template>
  <div class="wa">
    <section class="hero">
      <div class="hl">
        <span class="lb">{{ staff ? 'Across their accounts' : 'Across your accounts' }}</span>
        <b class="big">{{ fmt(totalUsd, 'USD', 2) }}</b>
        <span v-for="[c, v] in otherCur" :key="c" class="alt">+ {{ fmt(v, c) }}</span>
        <span class="nw">{{ empty ? (staff ? 'Nothing linked yet. Accounts appear here as they are set up.' : 'Nothing linked yet. Set up your accounts below and your balance builds up here.') : 'Net worth ' + fmt(s.totals?.net_worth ?? 0) + ((s.totals?.net_worth ?? 0) > totalUsd ? ', including private investments' : '') }}</span>
        <div v-if="!empty" class="ar4"><span v-for="a in areas" :key="a.l"><i :class="a.cls" />{{ a.l }} <b>{{ fmt(a.v) }}</b></span></div>
      </div>
      <div v-if="actions.length" class="qa">
        <button v-for="a in actions" :key="a.l" type="button" class="qb" :disabled="a.off || (preview && !staff)" @click="a.f()">
          <span class="qi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICON[a.ic]" /></span>{{ a.l }}
        </button>
      </div>
    </section>

    <nav class="tabs" role="tablist">
      <button v-for="[k, l, ic] in TABS" :key="k" type="button" role="tab" class="tb" :class="{ on: tab === k }" :aria-selected="tab === k" @click="open(k)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICON[ic]" />{{ l }}<em v-if="counts[k]">{{ counts[k] }}</em>
      </button>
    </nav>
    <p v-if="ok" class="okm">{{ ok }}</p><p v-if="msg" class="error">{{ msg }}</p>

    <!-- Overview -->
    <template v-if="tab === 'ov'">
      <section v-if="!setupDone" class="pn">
        <div class="ph"><div><b>{{ staff ? 'Set-up progress' : 'Get set up' }}</b><span>{{ staff ? 'What the client has set up so far.' : 'Each step is optional; do them in any order.' }}</span></div></div>
        <div class="steps"><button v-for="(x, i) in steps" :key="x.t" type="button" class="stp" :class="{ done: x.done }" @click="open(x.tab)"><span class="n">{{ x.done ? '✓' : i + 1 }}</span><span><b>{{ x.t }}</b><em>{{ x.done ? 'Done' : x.sub }}</em></span></button></div>
      </section>
      <section class="pn">
        <div class="ph"><div><b>Active accounts</b><span>{{ cards.length ? 'Everything set up, in one place. Open a tab above for each kind.' : staff ? 'The client\'s accounts show here as cards once set up.' : 'Your accounts show here as cards.' }}</span></div></div>
        <div class="cards">
          <button v-for="c in cards" :key="c.key" type="button" class="cd" :class="[c.kind, { warn: c.warn }]" @click="open(c.tab)">
            <span class="ct"><span class="tp"><i v-if="c.kind === 'coin'" class="tk">{{ c.cur === 'USDT' ? '₮' : '$' }}</i>{{ c.top }}</span><span v-if="c.mask" class="mk">{{ /^\d+$/.test(c.mask) ? '•• ' + c.mask : c.mask }}</span></span>
            <span class="tt">{{ c.title }}</span>
            <b class="vv">{{ c.value == null ? '—' : fmt(c.value, c.cur, 2) }}</b>
            <span class="ft"><span v-if="c.live" class="dot" />{{ c.foot }}</span>
          </button>
          <div v-if="!cards.length" class="ghost"><span class="pl">+</span><b>No accounts yet</b><span>{{ staff ? 'Nothing set up yet' : 'Start with any step above' }}</span></div>
        </div>
      </section>
      <div class="g2">
        <section class="pn">
          <div class="ph"><div><b>Net worth over time</b><span>At each month end</span></div><span v-if="chart" class="tag" :class="chart.change >= 0 ? 'up' : 'dn'">{{ chart.change >= 0 ? '+' : '−' }}{{ fmt(Math.abs(chart.change)) }}</span></div>
          <div v-if="chart" class="chart"><svg viewBox="0 0 600 180" preserveAspectRatio="none" role="img" aria-label="Net worth over time"><defs><linearGradient id="wag" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2675b0" stop-opacity=".22" /><stop offset="1" stop-color="#2675b0" stop-opacity="0" /></linearGradient></defs>
            <g stroke="rgba(15,17,21,.07)"><line x1="0" x2="600" y1="40" y2="40" /><line x1="0" x2="600" y1="90" y2="90" /><line x1="0" x2="600" y1="140" y2="140" /></g><path :d="chart.area" fill="url(#wag)" /><path :d="chart.line" fill="none" stroke="#1c547d" stroke-width="2" vector-effect="non-scaling-stroke" /></svg>
            <div class="ax"><span>{{ chart.first }}</span><span>{{ chart.mid }}</span><span>{{ chart.last }}</span></div></div>
          <div v-else class="emp tall"><span class="ei"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICON.chart" /></span><b>The chart starts with the first month end</b><span>One point each month</span></div>
        </section>
        <section class="pn">
          <div class="ph"><div><b>Activity</b><span>Money in and out, conversions and trades</span></div><button v-if="activity.length > 6" type="button" class="lk" @click="more = !more">{{ more ? 'Less' : 'All ' + activity.length + ' →' }}</button></div>
          <div v-for="r in shown" :key="r.key" class="arow" :class="r.state">
            <span class="ai" :class="r.icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" v-html="ICON[r.icon]" /></span>
            <span class="at"><b>{{ r.title }}</b><em>{{ day(r.at) }}<template v-if="r.sub"> · {{ r.sub }}</template></em></span>
            <span class="aa"><b :class="{ pos: r.sign > 0 }">{{ r.sign > 0 ? '+' : r.sign < 0 ? '−' : '' }}{{ fmt(r.amount, r.cur, 2) }}</b><em v-if="r.state" class="sx" :class="r.state">{{ r.state === 'pending' ? 'Pending' : 'Failed' }}</em></span>
          </div>
          <div v-if="!activity.length" class="emp"><span class="ei"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICON.flow" /></span><b>No activity yet</b><span>Shows here as it happens.</span></div>
        </section>
      </div>
    </template>

    <!-- Aidi investing -->
    <template v-else-if="tab === 'inv'">
      <section class="pn">
        <div class="ph"><div><b>{{ fin && !al ? 'Aidi wallet' : 'Aidi investing account' }}</b><span>{{ fin && !al ? 'Where you keep naira and dollars with us, and save.' : 'Where you buy and sell with us.' }}</span></div>
          <span v-if="al" class="tag" :class="alReady ? 'up' : alOpen ? 'wn' : 'wn'">{{ !alOpen ? 'Not opened yet' : alReady ? 'Open' : alStatus === 'ACTION_REQUIRED' ? 'Needs information' : alStatus === 'REJECTED' ? 'Not approved' : 'Being checked' }}</span></div>
        <div v-if="investCards.length" class="cards">
          <div v-for="c in investCards" :key="c.key" class="cd" :class="c.kind"><span class="ct"><span class="tp">{{ c.top }}</span><span v-if="c.mask" class="mk">•• {{ c.mask }}</span></span><span class="tt">{{ c.title }}</span><b class="vv">{{ c.value == null ? '—' : fmt(c.value, c.cur, 2) }}</b><span class="ft">{{ c.foot }}</span></div>
          <div v-if="al && alOpen && al.trading" class="k3"><div><span>Invested</span><b>{{ fmt(Number(al.trading.equity) - Number(al.trading.cash)) }}</b></div><div><span>Cash ready to invest</span><b>{{ fmt(al.trading.cash) }}</b><em>arrives 1–3 days after you add money</em></div><div><span>Buying power</span><b>{{ fmt(al.trading.buying_power ?? al.trading.cash) }}</b></div></div>
        </div>
        <slot name="investing" />
        <p v-if="!al && !fin" class="mut">{{ staff ? 'No investing provider is switched on for this client\'s country yet. Turn one on in Wealth → Settings.' : 'Investing is not available on your account yet. Your adviser will tell you when it is.' }}</p>
      </section>
      <InvestPanel v-if="panelApi && (al || fin || inv?.savings || inv?.enabled?.busha)" :api="panelApi" :staff="panelStaff" :client-id="clientId" :compact="compact" only="alpaca,wallet,crypto,savings" />
    </template>

    <!-- Banks -->
    <template v-else-if="tab === 'bnk'">
      <section class="pn">
        <div class="ph"><div><b>Your banks</b><span>Where money comes from and goes back to.</span></div><button v-if="canLinkBank && !staff" class="btn secondary sm" type="button" @click="emit('linkBank')">{{ banks.length ? 'Link another' : 'Link a bank' }}</button></div>
        <div class="cards">
          <div v-for="c in bankCards" :key="c.key" class="cd" :class="c.kind"><span class="ct"><span class="tp">{{ c.top }}</span><span v-if="c.mask" class="mk">•• {{ c.mask }}</span></span><span class="tt">{{ c.title }}</span><b class="vv">{{ c.value == null ? '—' : fmt(c.value, c.cur, 2) }}</b><span class="ft"><span v-if="c.live" class="dot" />{{ c.foot }}</span></div>
          <button v-if="canLinkBank && !staff" type="button" class="ghost" @click="emit('linkBank')"><span class="pl">+</span><b>{{ banks.length ? 'Link another bank' : 'Link your first bank' }}</b><span>Its live balance shows here</span></button>
          <div v-else-if="!banks.length" class="ghost"><span class="pl">+</span><b>No bank linked yet</b><span>{{ staff ? 'The client links banks from their portal' : 'Linking a bank is coming soon for your account' }}</span></div>
        </div>
        <p class="ft2">Read-only{{ staff ? ' through Plaid' : '' }}: we never move money from {{ staff ? 'a client\'s' : 'your' }} bank without {{ staff ? 'them' : 'you' }}.</p>
      </section>
    </template>

    <!-- Accounts elsewhere -->
    <template v-else-if="tab === 'els'">
      <section class="pn">
        <div class="ph"><div><b>Accounts elsewhere</b><span>Investments you hold with other firms. We track them for your plan; we can't trade them.</span></div><button v-if="elsewhere.length && (staff || canBroker)" class="btn sm" type="button" :disabled="busy === 'new'" @click="connect()">{{ busy === 'new' ? 'Opening…' : 'Connect a brokerage' }}</button></div>
        <template v-if="elsewhere.length">
          <div class="mini"><div><span>Total</span><b>{{ fmt(elsTotal) }}</b><em>{{ elsewhere.length }} account{{ elsewhere.length === 1 ? '' : 's' }} at {{ firms }} firm{{ firms === 1 ? '' : 's' }}</em></div>
            <div v-for="x in elsSplit" :key="x.k"><span><i :class="'k' + x.k[0]" />{{ x.k }}</span><b>{{ fmt(x.v) }}</b><em>{{ elsTotal > 0 ? Math.round((x.v / elsTotal) * 100) : 0 }}%</em></div></div>
          <div class="list">
            <div v-for="e in elsewhere" :key="e.key" class="er">
              <span class="lo" :class="{ hand: e.manual }">{{ initials(e.inst) }}</span>
              <span class="en"><b>{{ e.inst }}</b><em>{{ e.name }} · {{ e.kind }} · {{ e.manual ? 'entered by hand · as of ' + when(e.manual.as_of) : 'connected' }}</em></span>
              <button v-if="e.manual" type="button" class="tag act" @click="emit('edit', e.manual)">Update</button>
              <button v-else-if="!e.live && (staff || canBroker)" type="button" class="tag wn act" :disabled="busy === e.link?.id" @click="connect(e.link ?? undefined)">{{ busy === e.link?.id ? 'Opening…' : 'Sign in again' }}</button>
              <span v-else class="tag" :class="e.live ? 'up' : 'wn'">{{ e.live ? 'Live' : 'Updates paused' }}</span>
              <b class="amt">{{ fmt(e.value, e.cur) }}</b>
            </div>
          </div>
          <p class="ft2">Connected accounts update by themselves each day, read-only. A firm that can't connect can be added by hand: <button type="button" class="lk" @click="emit('add', '')">+ Add one by hand</button></p>
        </template>
        <template v-else>
          <div v-if="staff || canBroker" class="plaid"><span class="pi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICON.link" /></span><span class="pt"><b>Connect a brokerage</b><span>Charles Schwab, Fidelity, Vanguard, Robinhood, Coinbase and many others. {{ staff ? 'Sign in with them once' : 'Sign in with them once' }}; balances update by themselves, read-only.</span></span><button class="btn sm" type="button" :disabled="busy === 'new'" @click="connect()">{{ busy === 'new' ? 'Opening…' : 'Connect' }}</button></div>
          <div class="emp"><span class="ei"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICON.box" /></span><b>No accounts elsewhere yet</b><span>Connected accounts appear here with their balance and type (retirement, taxable, crypto).</span><button type="button" class="lk" @click="emit('add', '')">{{ staff || canBroker ? 'Can\'t find the firm? Add one by hand' : 'Add one by hand' }}</button></div>
        </template>
      </section>
    </template>

    <!-- Stablecoins -->
    <template v-else>
      <section class="pn">
        <div class="ph"><div><b>Stablecoins</b><span>Digital dollars (USDT and USDC) held for {{ staff ? 'the client' : 'you' }} in custody. Receive, send and convert.</span></div></div>
        <div v-if="st" class="tok"><div v-for="x in (coins.length ? coins : COINS.map((c) => ({ c, nets: [] as string[], v: 0 })))" :key="x.c" class="tkn"><span class="tki" :class="x.c">{{ x.c === 'USDT' ? '₮' : '$' }}</span><span><b>{{ x.c }}</b><em>{{ x.nets.join(' · ') || 'Not set up' }}</em></span><span class="tv"><b>{{ x.v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }}</b><em>≈ {{ fmt(x.v, 'USD', 2) }}</em></span></div></div>
        <p v-if="st && !coins.some((x) => x.v > 0)" class="ft2">{{ staff ? 'No stablecoins yet.' : 'No stablecoins yet. Get your own address under Receive below. Send only the coin and network shown, or it is lost.' }}</p>
        <div v-if="!st" class="emp"><span class="ei"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICON.coin" /></span><b>Stablecoins aren't switched on{{ staff ? '' : ' for your account yet' }}</b><span>{{ staff ? 'Turn them on in Wealth → Settings → Stablecoins.' : 'Your adviser will tell you when they are.' }}</span></div>
      </section>
      <InvestPanel v-if="panelApi && st" :api="panelApi" :staff="panelStaff" :client-id="clientId" only="stable" />
    </template>
  </div>
</template>
<style scoped>
.wa { display: flex; flex-direction: column; gap: 12px; margin-bottom: 12px; }
.mut { color: var(--c-muted); font-size: 13px; margin: 0; } .error { color: var(--c-danger); margin: 0; } .okm { color: var(--c-ok); margin: 0; }
.hero { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 24px; align-items: end; padding: 24px 26px; color: #fff; position: relative; overflow: hidden;
  background: radial-gradient(120% 140% at 100% 0%, rgba(38,117,176,.45) 0%, rgba(38,117,176,0) 55%), linear-gradient(135deg, #0c1a2e 0%, #13294a 100%); }
.hl { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.lb { font-size: 12.5px; color: rgba(255,255,255,.7); } .big { font-size: 40px; font-weight: 600; letter-spacing: -.02em; line-height: 1.1; font-variant-numeric: tabular-nums; }
.alt { font-size: 15px; color: rgba(255,255,255,.85); } .nw { font-size: 12.5px; color: rgba(255,255,255,.62); }
.ar4 { display: flex; gap: 18px; flex-wrap: wrap; margin-top: 12px; font-size: 12px; color: rgba(255,255,255,.7); } .ar4 span { display: inline-flex; align-items: center; gap: 6px; } .ar4 b { color: #fff; font-weight: 600; } .ar4 i { width: 8px; height: 8px; display: inline-block; }
.a1 { background: #fff; } .a2 { background: #8fbfe6; } .a3 { background: #4d93c9; } .a4 { background: #b9d6ee; }
.qa { display: flex; gap: 14px; flex-wrap: wrap; justify-content: flex-end; }
.qb { display: flex; flex-direction: column; align-items: center; gap: 6px; background: none; border: 0; color: #fff; font: inherit; font-size: 12px; cursor: pointer; padding: 0; min-width: 64px; } .qb:disabled { opacity: .45; cursor: default; }
.qi { width: 46px; height: 46px; border-radius: 50%; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.2); display: flex; align-items: center; justify-content: center; } .qi svg { width: 20px; height: 20px; } .qb:not(:disabled):hover .qi { background: rgba(255,255,255,.22); }
.tabs { display: flex; gap: 2px; background: #fff; border: 1px solid var(--c-rule); padding: 4px; overflow-x: auto; }
.tb { display: flex; align-items: center; gap: 8px; padding: 9px 14px; font: inherit; font-size: 13.5px; color: var(--c-ink-soft); background: none; border: 0; cursor: pointer; white-space: nowrap; }
.tb svg { width: 16px; height: 16px; opacity: .8; } .tb:hover { background: var(--c-paper-2); } .tb.on { background: var(--c-navy); color: #fff; }
.tb em { font-style: normal; font-size: 11.5px; padding: 0 6px; background: var(--c-paper-2); color: var(--c-muted); } .tb.on em { background: rgba(255,255,255,.16); color: #fff; }
.pn { background: #fff; border: 1px solid var(--c-rule); padding: 18px 22px; display: flex; flex-direction: column; gap: 14px; }
.ph { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; } .ph b { display: block; font-size: 15.5px; } .ph span { display: block; font-size: 12.5px; color: var(--c-muted); margin-top: 2px; }
.tag { font-size: 11.5px; padding: 2px 8px; background: var(--c-paper-2); white-space: nowrap; border: 0; font-family: inherit; } .tag.up { background: #e6eef6; color: var(--c-blue-deep); } .tag.dn, .tag.wn { background: #fff6e6; color: #7a4a06; } .tag.act { cursor: pointer; } .tag.act:hover { filter: brightness(.96); }
.steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
.stp { border: 1px solid var(--c-rule-strong); padding: 12px 14px; display: flex; gap: 10px; align-items: flex-start; background: #fff; font: inherit; text-align: left; cursor: pointer; } .stp:hover { border-color: var(--c-navy); }
.stp .n { width: 22px; height: 22px; flex: none; border: 1px solid var(--c-rule-strong); display: flex; align-items: center; justify-content: center; font-size: 12px; color: var(--c-blue-deep); }
.stp b { display: block; font-size: 13.5px; } .stp em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); } .stp.done { border-color: var(--c-blue-deep); } .stp.done .n { background: var(--c-blue-deep); color: #fff; border-color: var(--c-blue-deep); }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(236px, 1fr)); gap: 12px; }
.cd { position: relative; height: 148px; padding: 14px 16px; display: flex; flex-direction: column; color: #fff; overflow: hidden; border: 0; font: inherit; text-align: left; background: linear-gradient(135deg, #0c1a2e 0%, #183456 100%); }
button.cd { cursor: pointer; } button.cd:hover { filter: brightness(1.12); }
.cd::after { content: ''; position: absolute; right: -38px; top: -48px; width: 124px; height: 124px; border-radius: 50%; background: rgba(120,170,230,.16); pointer-events: none; }
.cd.debt { background: linear-gradient(135deg, #2b3340 0%, #444e5e 100%); } .cd.broker { background: linear-gradient(135deg, #1c547d 0%, #2675b0 100%); }
.cd.invest { background: linear-gradient(135deg, #0f1115 0%, #2a2f38 100%); } .cd.invest::after { background: rgba(255,255,255,.08); } .cd.wallet { background: linear-gradient(135deg, #1a4b72 0%, #3b86c0 100%); }
.cd.coin { background: #fff; color: var(--c-ink); border: 1px solid var(--c-rule-strong); } .cd.coin::after { background: rgba(38,117,176,.08); }
.cd.manual { background: var(--c-paper-2); color: var(--c-ink); } .cd.manual::after { background: rgba(15,17,21,.04); }
.ct { display: flex; justify-content: space-between; align-items: center; gap: 8px; position: relative; z-index: 1; }
.tp { display: inline-flex; align-items: center; gap: 8px; font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .cd.coin .tp, .cd.manual .tp { letter-spacing: .04em; }
.tk { width: 24px; height: 24px; border-radius: 50%; background: var(--c-blue-deep); color: #fff; display: inline-flex; align-items: center; justify-content: center; font-style: normal; font-size: 13px; letter-spacing: 0; }
.mk { font-size: 12px; opacity: .8; white-space: nowrap; flex: none; text-transform: uppercase; letter-spacing: .04em; }
.tt { font-size: 12.5px; opacity: .78; margin-top: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; position: relative; z-index: 1; }
.vv { margin-top: auto; font-size: 23px; font-weight: 600; letter-spacing: -.01em; font-variant-numeric: tabular-nums; position: relative; z-index: 1; }
.ft { display: flex; align-items: center; gap: 6px; font-size: 11px; letter-spacing: .06em; text-transform: uppercase; opacity: .75; margin-top: 4px; position: relative; z-index: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cd.coin .ft, .cd.manual .ft { text-transform: none; letter-spacing: 0; font-size: 11.5px; } .cd.warn .ft { opacity: 1; color: #ffd8a8; }
.dot { width: 6px; height: 6px; border-radius: 50%; background: #7fc3ff; box-shadow: 0 0 0 3px rgba(127,195,255,.2); flex: none; }
.ghost { height: 148px; border: 1.5px dashed var(--c-rule-strong); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; color: var(--c-blue-deep); font: inherit; font-size: 13px; text-align: center; padding: 10px;
  background: repeating-linear-gradient(135deg, #fff 0 10px, #fafaf8 10px 20px); } button.ghost { cursor: pointer; } button.ghost:hover { border-color: var(--c-navy); }
.ghost span:not(.pl) { font-size: 12px; color: var(--c-muted); } .pl { font-size: 26px; line-height: 1; }
.k3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-content: center; grid-column: span 2; } .k3 span { display: block; font-size: 12.5px; color: var(--c-muted); } .k3 b { display: block; font-size: 22px; font-weight: 600; margin: 2px 0; } .k3 em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.g2 { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 12px; }
.chart svg { width: 100%; height: 180px; display: block; } .ax { display: flex; justify-content: space-between; font-size: 12px; color: var(--c-muted); margin-top: 6px; }
.emp { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 18px 0; text-align: center; color: var(--c-muted); font-size: 12.5px; } .emp b { color: var(--c-ink); font-size: 14px; } .emp.tall { min-height: 200px; justify-content: center; }
.ei { width: 46px; height: 46px; border-radius: 50%; background: var(--c-paper-2); display: flex; align-items: center; justify-content: center; color: var(--c-ink-soft); margin-bottom: 4px; } .ei svg { width: 20px; height: 20px; }
.arow { display: grid; grid-template-columns: 38px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 10px 0; border-top: 1px solid var(--c-rule); }
.ai { width: 38px; height: 38px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: var(--c-paper-2); color: var(--c-ink-soft); } .ai svg { width: 17px; height: 17px; }
.ai.down { background: #e6eef6; color: var(--c-blue-deep); } .ai.swap { background: #eef3f8; color: var(--c-blue); } .ai.chart { background: #0c1a2e; color: #fff; }
.at { min-width: 0; } .at b { display: block; font-size: 14px; font-weight: 600; } .at em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aa { text-align: right; } .aa b { display: block; font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; } .aa b.pos { color: var(--c-blue-deep); }
.sx { display: inline-block; font-style: normal; font-size: 11px; padding: 1px 6px; margin-top: 2px; } .sx.pending { background: #fff6e6; color: #7a4a06; } .sx.failed { background: #fdecea; color: var(--c-danger); } .arow.failed .aa b { color: var(--c-muted); text-decoration: line-through; }
.lk { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; color: var(--c-blue-deep); cursor: pointer; }
.mini { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; } .mini > div { border: 1px solid var(--c-rule-strong); padding: 12px 14px; } .mini span { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--c-muted); } .mini b { display: block; font-size: 18px; margin: 2px 0; } .mini em { font-style: normal; font-size: 12px; color: var(--c-blue-deep); }
.mini i { width: 8px; height: 8px; display: inline-block; } .kR { background: #0c1a2e; } .kT { background: #2675b0; } .kC { background: #8fbfe6; }
.er { display: grid; grid-template-columns: 38px minmax(0, 1fr) auto auto; gap: 12px; align-items: center; padding: 11px 0; border-top: 1px solid var(--c-rule); }
.lo { width: 38px; height: 38px; display: flex; align-items: center; justify-content: center; background: #e6eef6; color: var(--c-blue-deep); font-weight: 600; font-size: 13px; } .lo.hand { background: var(--c-paper-2); color: var(--c-muted); }
.en { min-width: 0; } .en b { display: block; font-size: 14px; } .en em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .amt { font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ft2 { font-size: 12px; color: var(--c-muted); margin: 0; }
.plaid { display: flex; align-items: center; gap: 14px; padding: 14px 16px; background: #f6f9fc; border: 1px solid #dce7f1; }
.pi { width: 40px; height: 40px; flex: none; display: flex; align-items: center; justify-content: center; background: #e6f0f8; color: var(--c-blue); } .pi svg { width: 18px; height: 18px; }
.pt { flex: 1; min-width: 0; } .pt b { display: block; } .pt span { font-size: 12.5px; color: var(--c-muted); }
.tok { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.tkn { border: 1px solid var(--c-rule-strong); padding: 14px 16px; display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; gap: 12px; align-items: center; }
.tki { width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 700; font-size: 17px; background: var(--c-blue-deep); } .tki.USDC { background: var(--c-blue); }
.tkn b { display: block; font-size: 15px; } .tkn em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); } .tv { text-align: right; } .tv b { font-size: 18px; font-variant-numeric: tabular-nums; }
@media (max-width: 760px) {
  .hero { grid-template-columns: 1fr; padding: 20px; } .big { font-size: 32px; } .qa { justify-content: flex-start; }
  .g2, .mini, .tok { grid-template-columns: 1fr; } .k3 { grid-template-columns: 1fr 1fr 1fr; grid-column: auto; }
  .cards { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; } .cd, .ghost { flex: 0 0 228px; scroll-snap-align: start; }
  .er { grid-template-columns: 38px minmax(0, 1fr) auto; } .er .tag { display: none; } .plaid { flex-wrap: wrap; }
}
</style>
