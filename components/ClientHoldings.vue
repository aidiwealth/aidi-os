<script setup lang="ts">
// A wealth client's holdings: the mix by type and net worth over time, then the list. Staff can add and edit; the client
// portal shows the same view read-only.
const props = defineProps<{ s: Record<string, any>; staff?: boolean; linkTo?: (symbol: string) => string; accountsTo?: string }>()
// With nothing held yet: a friendly start (the Accounts page tab it opens is remembered there).
function openAccounts(tabKey: string) { try { localStorage.setItem('wm_acc_tab', tabKey) } catch { /* private mode */ } if (props.accountsTo) void navigateTo(props.accountsTo) }
// Listed holdings (a ticker from the brokerage or in the name) open their own page when linkTo is given.
const symOf = (h: Record<string, any>) => { const t = String(h.meta?.symbol ?? String(h.name ?? '').match(/^([A-Z][A-Z0-9.]{0,6}) · /)?.[1] ?? '').toUpperCase(); return /^[A-Z][A-Z0-9.]{0,6}$/.test(t) && !['cash', 'liability', 'real_estate', 'private_equity', 'private_stake', 'venture', 'secondaries'].includes(h.category) ? t : '' }
const emit = defineEmits<{ add: []; edit: [h: Record<string, any>] }>()
const money2 = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)
const money = (v: number | string | null | undefined, c = 'USD') => (v == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(Number(v)))
const TYPE: Record<string, string> = { public_securities: 'Stocks & ETFs', private_equity: 'Private companies', real_estate: 'Property', precious_metals: 'Gold & silver', crypto: 'Crypto', cash: 'Cash', bonds: 'Bonds', fund: 'Funds', retirement: 'Retirement', liability: 'Liability', other: 'Other' }
const typeOf = (c: string) => TYPE[c] ?? c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase())
const today = new Date().toISOString().slice(0, 10)
const ageDays = (d: string | null) => (d ? Math.round((Date.parse(today) - Date.parse(d)) / 86400e3) : 9999)
const rows = computed(() => (props.s.holdings as Record<string, any>[]).map((h) => {
  const value = Number(h.current_value ?? h.cost ?? 0), cost = h.cost == null ? null : Number(h.cost)
  return { ...h, value, costN: cost, gain: cost != null && cost > 0 ? value - cost : null, stale: !h.live && ageDays(h.as_of) > 45 } as Record<string, any>
}).sort((a, b) => b.value - a.value))
const maxGain = computed(() => Math.max(1, ...rows.value.map((r) => Math.abs(r.gain ?? 0))))
const live = computed(() => rows.value.filter((r) => r.live).length)
const stale = computed(() => rows.value.filter((r) => r.stale).length)
const places = computed(() => new Set(rows.value.map((r) => r.platform || 'Held directly')).size)
const t = computed(() => props.s.totals as { invested: number; cash: number })
// Gain only over holdings with a recorded cost (in US dollars), so uncosted lines don't count as profit.
const known = computed(() => { const k = rows.value.filter((r) => r.gain != null && r.currency === 'USD'); const cost = k.reduce((a, r) => a + r.costN, 0); return { cost, gain: k.reduce((a, r) => a + r.gain, 0) } })
const gainPct = computed(() => (known.value.cost > 0 ? (known.value.gain / known.value.cost) * 100 : null))
// One line holding most of the value, with no breakdown: the mix and the risk can't be read until it is itemised.
const lump = computed(() => { const tot = rows.value.reduce((a, r) => a + (r.currency === 'USD' ? r.value : 0), 0); const top = rows.value.find((r) => r.category === 'other' && r.currency === 'USD'); return top && tot > 0 && top.value / tot >= 0.5 ? { name: top.name, pct: Math.round((top.value / tot) * 100) } : null })
// The list: grouped by type or by account, each group with its subtotal, gain and weight, and folding away. Each row:
// ticker, short name, units and where it's held; price and today's move (listed only); value and cost; gain in $ and
// %; weight. A date shows only when a value is out of date. Cash and private stakes have no gain to show.
const PRIV = ['private_equity', 'private_stake', 'venture', 'secondaries']
const ORDER = ['private_equity', 'private_stake', 'venture', 'secondaries', 'retirement', 'public_securities', 'fund', 'bonds', 'crypto', 'precious_metals', 'real_estate', 'cash', 'other', 'liability']
const GROUP: Record<string, string> = { private_equity: 'Private investments', private_stake: 'Private stakes', venture: 'Venture', secondaries: 'Secondaries', retirement: 'Retirement', public_securities: 'Stocks & ETFs', fund: 'Funds', bonds: 'Bonds', crypto: 'Crypto', precious_metals: 'Gold & silver', real_estate: 'Property', cash: 'Cash', other: 'Other', liability: 'Owed' }
const by = ref<'type' | 'account'>('type'), sort = ref<'value' | 'gain' | 'today' | 'name'>('value'), q = ref(''), shut = ref(new Set<string>())
const where = (h: Record<string, any>) => (h.platform ?? 'Held directly') + (h.meta?.account ? ' · ' + h.meta.account : '')
const short = (h: Record<string, any>) => { let n = String(h.name ?? ''); const sy = symOf(h); if (sy && n.startsWith(sy + ' · ')) n = n.slice(sy.length + 3); if (n.includes(' - ')) n = n.split(' - ').pop()!; return n.replace(/\s+·\s+The Gbolade Family.*$/, '') }
const syms = computed(() => [...new Set(rows.value.map(symOf).filter(Boolean))])
const { data: quotes } = useFetch<Record<string, { price: number; change_pct: number | null }>>('/api/w/quotes', { query: computed(() => ({ s: syms.value.join(',') })), server: false, default: () => ({}) })
const total = computed(() => rows.value.reduce((a, r) => a + (r.currency === 'USD' && r.category !== 'liability' ? r.value : 0), 0))
const odd = (r: Record<string, any>) => r.costN != null && r.costN > 0 && r.value / r.costN > 50
const items = computed(() => rows.value.map((r) => {
  const sy = symOf(r), qt = sy ? quotes.value?.[sy] : undefined, qty = r.meta?.qty != null ? Number(r.meta.qty) : null
  return { r, sy, name: short(r), qty, price: qt?.price ?? (r.live && qty ? r.value / qty : null), today: qt?.change_pct ?? null, gain: odd(r) || (['cash', 'liability'].includes(r.category) || PRIV.includes(r.category)) ? null : r.gain, weight: total.value > 0 && r.currency === 'USD' ? (r.value / total.value) * 100 : null, odd: odd(r) }
}))
const groups = computed(() => {
  const term = q.value.trim().toLowerCase()
  const list = items.value.filter((x) => !term || (x.name + ' ' + x.sy + ' ' + where(x.r) + ' ' + (GROUP[x.r.category] ?? '')).toLowerCase().includes(term))
  const key = (x: typeof list[number]) => (by.value === 'type' ? x.r.category : where(x.r))
  const m = new Map<string, typeof list>()
  for (const x of list) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k)!.push(x) }
  const cmp = { value: (a: any, b: any) => b.r.value - a.r.value, gain: (a: any, b: any) => (b.gain ?? -1e18) - (a.gain ?? -1e18), today: (a: any, b: any) => (b.today ?? -1e9) - (a.today ?? -1e9), name: (a: any, b: any) => a.name.localeCompare(b.name) }[sort.value]
  return [...m.entries()].map(([k, xs]) => {
    xs.sort(cmp)
    const val = xs.reduce((a, x) => a + (x.r.currency === 'USD' ? x.r.value : 0), 0), withCost = xs.filter((x) => x.gain != null && x.r.currency === 'USD')
    const cost = withCost.reduce((a, x) => a + x.r.costN, 0), gain = withCost.reduce((a, x) => a + x.gain, 0)
    return { k, label: by.value === 'type' ? GROUP[k] ?? typeOf(k) : k, xs, val, gain: cost ? gain : null, gp: cost ? (gain / cost) * 100 : null, w: total.value ? (val / total.value) * 100 : 0 }
  }).sort((a, b) => (by.value === 'type' ? ORDER.indexOf(a.k) - ORDER.indexOf(b.k) : b.val - a.val))
})
// The summary strip: total, today's move on listed holdings, gain where cost is known, what isn't tied up in private
// stakes, and the mix as one bar.
const todayMove = computed(() => { let mv = 0, base = 0; for (const x of items.value) if (x.today != null && x.r.currency === 'USD') { const prev = x.r.value / (1 + x.today / 100); mv += x.r.value - prev; base += prev } return base ? { v: mv, p: (mv / base) * 100 } : null })
const gainAll = computed(() => { const k = items.value.filter((x) => x.gain != null && x.r.currency === 'USD'); const c = k.reduce((a, x) => a + x.r.costN, 0); return c ? { v: k.reduce((a, x) => a + x.gain, 0), p: (k.reduce((a, x) => a + x.gain, 0) / c) * 100 } : null })
const liquid = computed(() => total.value - items.value.filter((x) => PRIV.includes(x.r.category) && x.r.currency === 'USD').reduce((a, x) => a + x.r.value, 0))
const SHADE = ['#0c1a2e', '#1c547d', '#2675b0', '#4d93c9', '#8fbfe6', '#b9d6ee', '#d5e3ef', '#c9cdd3', '#e3e5e8']
const mix = computed(() => { const m = new Map<string, number>(); for (const x of items.value) if (x.r.currency === 'USD' && x.r.category !== 'liability') m.set(x.r.category, (m.get(x.r.category) ?? 0) + x.r.value); return [...m.entries()].sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0])).map(([k, v], i) => ({ k, l: GROUP[k] ?? typeOf(k), v, p: total.value ? (v / total.value) * 100 : 0, c: SHADE[i % SHADE.length] })) })
// The client's view starts with every group folded (a tidy summary to open as they like); staff start open. A search
// opens everything it matches.
const isShut = (k: string) => !q.value.trim() && (props.staff ? shut.value.has(k) : !shut.value.has(k))
function fold(k: string) { const n = new Set(shut.value); if (n.has(k)) n.delete(k); else n.add(k); shut.value = n }
const pc = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(Math.abs(v) < 10 ? 1 : 0) + '%'
const signed = (v: number, c = 'USD') => (v >= 0 ? '+' : '−') + money(Math.abs(v), c)
const wt = (v: number | null) => (v == null ? '—' : v < 0.1 && v > 0 ? '<0.1%' : v.toFixed(v < 10 ? 1 : 0) + '%')
const monYr = (d: string | null) => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'no date')
const hist = computed(() => (props.s.history as { m: string; v: number }[] | undefined ?? []).map((x) => ({ label: new Date(x.m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }), value: x.v })))
const asOf = (d: string | null) => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'no date')
</script>
<template>
  <div class="chs">
    <section v-if="!rows.length" class="emp">
      <div class="ghost" aria-hidden="true"><div v-for="i in 8" :key="i" class="gl"><i class="t" /><i class="a" /><i class="b" /><i class="c" /></div></div>
      <div class="ec">
        <span class="ei"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19h16M6 15l4-4 3 3 5-6" /><path d="M15 8h3v3" /></svg></span>
        <h3>{{ staff ? 'No holdings yet' : 'Your holdings will show here' }}</h3>
        <p>{{ staff ? 'Holdings appear as the client connects brokerages or opens their investing account, or as you add them.' : 'Everything you own in one place: stocks and funds, retirement accounts, crypto, bonds, property and private stakes, with their value, gain and how they move each day.' }}</p>
        <div v-if="!staff" class="ways">
          <button type="button" class="way" @click="openAccounts('els')"><b>Connect a brokerage</b><span>Schwab, Fidelity, Robinhood and more, updated by themselves</span></button>
          <button type="button" class="way" @click="openAccounts('inv')"><b>Open your investing account</b><span>Buy US stocks, ETFs and crypto with us</span></button>
          <button type="button" class="way" @click="openAccounts('els')"><b>Add one by hand</b><span>Property, private stakes or a firm that can't connect</span></button>
        </div>
        <button v-else class="btn sm" type="button" @click="emit('add')">Add a holding</button>
      </div>
    </section>
    <section v-if="rows.length" class="sm4">
      <div><span>Total value</span><b>{{ money(total) }}</b><em>across {{ rows.length }} holding{{ rows.length === 1 ? '' : 's' }}</em></div>
      <div><span>Today</span><b :class="todayMove ? (todayMove.v >= 0 ? 'gu' : 'gd') : ''">{{ todayMove ? signed(todayMove.v) : '—' }}</b><em :class="todayMove ? (todayMove.v >= 0 ? 'gu' : 'gd') : ''">{{ todayMove ? (todayMove.p >= 0 ? '+' : '') + todayMove.p.toFixed(2) + '% on listed holdings' : 'no listed holdings priced today' }}</em></div>
      <div><span>Total gain</span><b :class="gainAll ? (gainAll.v >= 0 ? 'gu' : 'gd') : ''">{{ gainAll ? signed(gainAll.v) : '—' }}</b><em :class="gainAll ? (gainAll.v >= 0 ? 'gu' : 'gd') : ''">{{ gainAll ? (gainAll.p >= 0 ? '+' : '') + gainAll.p.toFixed(1) + '% on what you paid' : 'add costs to see the gain' }}</em></div>
      <div><span>Liquid (excl. private)</span><b>{{ money(liquid) }}</b><em>{{ total ? ((liquid / total) * 100).toFixed(1) + '% of the total' : '' }}</em></div>
      <div v-if="mix.length" class="mx4"><div class="bar"><i v-for="m in mix" :key="m.k" :style="{ width: Math.max(m.p, 0.4) + '%', background: m.c }" :title="m.l + ' ' + m.p.toFixed(1) + '%'" /></div>
        <div class="lg"><span v-for="m in mix" :key="m.k"><i :style="{ background: m.c }" />{{ m.l }} {{ m.p < 0.1 && m.p > 0 ? '<0.1' : m.p.toFixed(1) }}%</span></div></div>
    </section>
    <template v-if="rows.length">
    <div class="g2">
      <div class="card"><DonutChart title="By type" total-label="Total" currency="USD" :segments="s.by_class" /></div>
      <TrendChart v-if="hist.length >= 2" title="Value over time" sub="Net worth at each month end" :points="hist" unit="usd" />
      <div v-else class="card"><h3>Value over time</h3><p class="mut">The chart builds up month by month from today's values.</p></div>
    </div>
    <p v-if="lump" class="lump">{{ lump.pct }}% sits in one unitemised line ({{ lump.name }}). Break it down to see the real mix and risk.</p>
    <div class="ctl">
      <div class="cl"><div class="seg" role="tablist"><button type="button" :class="{ on: by === 'type' }" @click="by = 'type'">By type</button><button type="button" :class="{ on: by === 'account' }" @click="by = 'account'">By account</button></div>
        <label class="so">Sort <select v-model="sort"><option value="value">Value</option><option value="gain">Gain</option><option value="today">Today</option><option value="name">Name</option></select></label></div>
      <div class="cl"><input v-model="q" type="search" class="sr" placeholder="Search holdings" aria-label="Search holdings"><button v-if="staff" class="btn secondary sm" type="button" @click="emit('add')">Add holding</button></div>
    </div>
    <div class="hl2">
      <div class="hr hh"><span>Holding</span><span class="n">Price · today</span><span class="n">Value</span><span class="n">Gain</span><span class="n">Weight</span></div>
      <template v-for="g in groups" :key="g.k">
        <button type="button" class="hr gr" :aria-expanded="!isShut(g.k)" @click="fold(g.k)"><span class="gn"><i>{{ isShut(g.k) ? '▸' : '▾' }}</i><b>{{ g.label }}</b><em>{{ g.xs.length }} holding{{ g.xs.length === 1 ? '' : 's' }}</em></span><span class="n" /><span class="n"><b>{{ money(g.val) }}</b></span><span class="n" :class="g.gain == null ? '' : g.gain >= 0 ? 'gu' : 'gd'">{{ g.gain == null ? '' : signed(g.gain) + ' (' + pc(g.gp!) + ')' }}</span><span class="n">{{ wt(g.w) }}</span></button>
        <template v-if="!isShut(g.k)">
          <div v-for="x in g.xs" :key="x.r.id" class="hr rw">
            <span class="nm"><span class="tk">{{ x.sy || '' }}</span><span class="nt">
              <NuxtLink v-if="linkTo && x.sy" :to="linkTo(x.sy)" class="hl"><b>{{ x.name }}</b><i aria-hidden="true">›</i></NuxtLink><b v-else>{{ x.name }}</b>
              <em>{{ [x.qty != null ? x.qty.toLocaleString('en-US', { maximumFractionDigits: 4 }) + ' units' : '', by === 'type' ? where(x.r) : typeOf(x.r.category)].filter(Boolean).join(' · ') }}<span v-if="x.r.stale" class="old">{{ monYr(x.r.as_of) }}</span><button v-if="staff" class="lk" type="button" @click="emit('edit', x.r)">{{ x.r.stale ? 'Update' : 'Edit' }}</button></em></span></span>
            <span class="n">{{ x.price != null ? money2(x.price) : '—' }}<em v-if="x.today != null" :class="x.today >= 0 ? 'gu' : 'gd'">{{ x.today >= 0 ? '+' : '' }}{{ x.today.toFixed(2) }}% today</em></span>
            <span class="n"><b>{{ money(x.r.value, x.r.currency) }}</b><em v-if="x.r.costN != null && x.r.costN > 0 && x.r.category !== 'cash'">cost {{ money(x.r.costN, x.r.currency) }}</em></span>
            <span class="n"><template v-if="x.gain != null"><b :class="x.gain >= 0 ? 'gu' : 'gd'">{{ signed(x.gain, x.r.currency) }}</b><em :class="x.gain >= 0 ? 'gu' : 'gd'">{{ pc((x.gain / x.r.costN) * 100) }}</em></template><em v-else-if="x.odd">cost looks incomplete</em><template v-else>—</template></span>
            <span class="n">{{ wt(x.weight) }}</span>
          </div>
        </template>
      </template>
      <p v-if="!groups.length" class="mut pad">{{ q ? 'Nothing matches "' + q + '".' : 'No holdings yet.' }}</p>
    </div>
    <p class="mut">Listed prices update during market hours. A date shows only when a value was last updated a while ago.</p>
    </template>
  </div>
</template>
<style scoped>
.chs { display: flex; flex-direction: column; gap: 12px; }
.g2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; } .card { margin: 0; } .card h3 { margin: 0 0 8px; font-size: 15px; }
.lump { margin: 0; padding: 10px 14px; background: #fff6e6; color: #7a4a06; font-size: 13.5px; }
.sm4 { background: #fff; border: 1px solid var(--c-rule); padding: 18px 20px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.sm4 > div > span { display: block; font-size: 12px; color: var(--c-muted); } .sm4 > div > b { display: block; font-size: 24px; font-weight: 600; letter-spacing: -.01em; margin: 2px 0; font-variant-numeric: tabular-nums; } .sm4 > div > em { display: block; font-style: normal; font-size: 12.5px; color: var(--c-muted); }
.sm4 em.gu { color: var(--c-blue-deep); } .sm4 em.gd { color: var(--c-danger); }
.mx4 { grid-column: 1 / -1; } .bar { display: flex; height: 8px; gap: 2px; } .bar i { display: block; } .lg { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 8px; font-size: 12px; color: var(--c-muted); } .lg i { display: inline-block; width: 8px; height: 8px; margin-right: 6px; }
.emp { position: relative; background: #fff; border: 1px solid var(--c-rule); overflow: hidden; min-height: 460px; display: flex; align-items: center; justify-content: center; padding: 40px 20px; }
.ghost { position: absolute; inset: 0; padding: 34px 40px; display: flex; flex-direction: column; justify-content: space-between; opacity: .9; pointer-events: none; -webkit-mask-image: radial-gradient(ellipse 55% 60% at center, transparent 40%, #000 100%); mask-image: radial-gradient(ellipse 55% 60% at center, transparent 40%, #000 100%); }
.gl { display: grid; grid-template-columns: 46px 2.4fr 1fr 1fr; gap: 24px; align-items: center; } .gl i { display: block; height: 10px; background: var(--c-paper-2); } .gl .t { height: 10px; background: #dfe8f1; } .gl .a { width: 70%; } .gl .b, .gl .c { justify-self: end; width: 60%; }
.ec { position: relative; max-width: 620px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; }
.ec .ei { width: 56px; height: 56px; border-radius: 50%; background: #e6eef6; color: var(--c-blue-deep); display: flex; align-items: center; justify-content: center; } .ec .ei svg { width: 26px; height: 26px; }
.ec h3 { margin: 6px 0 0; font-size: 22px; letter-spacing: -.01em; } .ec p { margin: 0; color: var(--c-muted); font-size: 14px; line-height: 1.55; max-width: 520px; }
.ways { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 14px; width: 100%; }
.way { background: #fff; border: 1px solid var(--c-rule-strong); padding: 14px; text-align: left; font: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 4px; } .way:hover { background: #fafaf8; }
.way b { font-size: 14px; } .way span { font-size: 12.5px; color: var(--c-muted); line-height: 1.4; }
.ctl { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; align-items: center; } .cl { display: flex; gap: 12px; align-items: center; }
.seg { display: flex; border: 1px solid var(--c-rule-strong); background: #fff; } .seg button { font: inherit; font-size: 13px; padding: 7px 14px; background: none; border: 0; cursor: pointer; } .seg button.on { background: var(--c-navy); color: #fff; }
.so { font-size: 13px; color: var(--c-muted); display: flex; gap: 6px; align-items: center; } .so select { font: inherit; font-size: 13px; border: 1px solid var(--c-rule-strong); background: #fff; padding: 6px 8px; }
.sr { font: inherit; font-size: 13px; border: 1px solid var(--c-rule-strong); background: #fff; padding: 7px 12px; width: 220px; }
.hl2 { background: #fff; border: 1px solid var(--c-rule); }
.hr { display: grid; grid-template-columns: minmax(0, 2.6fr) minmax(0, 1fr) minmax(0, 1.1fr) minmax(0, 1.2fr) minmax(0, .7fr); gap: 16px; align-items: center; padding: 0 20px; }
.hh { height: 40px; font-size: 12px; color: var(--c-muted); }
.gr { width: 100%; min-height: 48px; border: 0; border-top: 1px solid var(--c-rule); background: none; font: inherit; font-size: 13.5px; text-align: left; cursor: pointer; color: var(--c-ink); }
.gn { display: flex; align-items: baseline; gap: 8px; min-width: 0; white-space: nowrap; overflow: hidden; } .gn i { font-style: normal; color: var(--c-muted); font-size: 11px; width: 10px; } .gn b { font-size: 14px; } .gn em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.rw { min-height: 60px; border-top: 1px solid var(--c-rule); font-size: 13.5px; padding-top: 8px; padding-bottom: 8px; }
.n { text-align: right; font-variant-numeric: tabular-nums; } .n em, .nt em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); } .n b { font-weight: 600; }
.nm { display: grid; grid-template-columns: 46px minmax(0, 1fr); gap: 10px; align-items: center; min-width: 0; padding-left: 18px; }
.tk { font-size: 11.5px; font-weight: 700; letter-spacing: .03em; color: var(--c-blue-deep); }
.nt { min-width: 0; } .nt b { display: block; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gu, .n em.gu { color: var(--c-blue-deep); } .gd, .n em.gd { color: var(--c-danger); } .warn { color: var(--c-warn); } .mut { color: var(--c-muted); font-size: 12.5px; } .pad { padding: 14px 20px; margin: 0; } .lk { background: none; border: 0; color: var(--c-blue-deep); cursor: pointer; font: inherit; font-size: 12.5px; padding: 0; }
.old { display: inline-block; font-size: 11px; padding: 0 6px; background: #fff6e6; color: #7a4a06; margin-left: 6px; }
.nt .lk { margin-left: 8px; }
.hl { color: inherit; text-decoration: none; display: flex; gap: 6px; align-items: baseline; min-width: 0; } .hl:hover b { color: var(--c-blue-deep); text-decoration: underline; } .hl i { font-style: normal; color: var(--c-muted); }
.lk { background: none; border: 0; color: var(--c-blue-deep); cursor: pointer; font: inherit; font-size: 12.5px; padding: 0; }
@media (max-width: 900px) { .ways { grid-template-columns: 1fr; } .ghost { display: none; } .sm4 { grid-template-columns: 1fr 1fr; } .g2 { grid-template-columns: 1fr; } .hr { grid-template-columns: minmax(0, 1fr) auto auto; padding: 0 14px; } .hr > :nth-child(2), .hr > :nth-child(5) { display: none; } .nm { grid-template-columns: 40px minmax(0, 1fr); padding-left: 0; } .sr { width: 100%; } .ctl .cl { flex-wrap: wrap; } }
</style>
