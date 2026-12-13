<script setup lang="ts">
// A wealth client's listed holding, simply: the price and its chart (with their average cost as a line), their position,
// where they hold it and a few facts. Read-only and advice-free. ?client= is staff previewing a client's view.
const route = useRoute(), router = useRouter()
const symbol = computed(() => String(route.params.symbol ?? '').toUpperCase())
const range = computed({ get: () => String(route.query.r ?? '1Y'), set: (v: string) => { void router.replace({ query: { ...route.query, r: v === '1Y' ? undefined : v } }) } })
const { data, error, pending } = await useFetch<Record<string, any>>('/api/w/holding', { query: computed(() => ({ symbol: symbol.value, r: range.value, ...(route.query.client ? { client: route.query.client } : {}) })), key: 'w-holding' })
useHead({ title: () => symbol.value + ' · My wealth' })
const back = computed(() => '/w?t=holdings' + (route.query.client ? '&client=' + route.query.client : ''))
const usd = (v: number | null | undefined, dp = 2) => (v == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: dp, maximumFractionDigits: dp }).format(v))
const money = (v: number | null | undefined, c = 'USD') => (v == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(v))
const mk = computed(() => data.value?.market as Record<string, any> | null)
const pos = computed(() => (data.value?.positions ?? []) as Record<string, any>[])
const value = computed(() => pos.value.reduce((s, p) => s + p.value, 0))
const qty = computed(() => (pos.value.every((p) => p.qty != null) ? pos.value.reduce((s, p) => s + p.qty, 0) : null))
const costed = computed(() => pos.value.filter((p) => p.cost != null && p.cost > 0))
const cost = computed(() => (costed.value.length ? costed.value.reduce((s, p) => s + p.cost, 0) : null))
const gain = computed(() => (cost.value != null ? costed.value.reduce((s, p) => s + p.value, 0) - cost.value : null))
const avg = computed(() => (cost.value != null && qty.value ? cost.value / qty.value : null))
const share = computed(() => (data.value?.invested ? (value.value / data.value.invested) * 100 : null))
const KIND: Record<string, string> = { stock: 'Stock', etf: 'ETF', crypto: 'Crypto' }
const CAT: Record<string, string> = { retirement: 'Retirement', public_securities: 'Taxable', crypto: 'Crypto', fund: 'Fund', bonds: 'Bonds', cash: 'Cash' }
const showCost = ref(true)
// The chart: the price line and its area, price labels on the right, dates along the bottom, the range's high and low,
// the average cost (the range stretches to show it), and on hover the date, price and what their units were worth then.
const H = 240, TOP = 14, BOT = 226
const chart = computed(() => {
  const p = (mk.value?.points ?? []) as { t: string; v: number }[]
  if (p.length < 2) return null
  const vs = p.map((x) => x.v).concat(showCost.value && avg.value ? [avg.value] : [])
  const lo0 = Math.min(...vs), hi0 = Math.max(...vs)
  const raw = (hi0 - lo0 || hi0 * 0.02 || 1) / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw)!
  const lo = Math.floor(lo0 / step) * step, hi = Math.ceil(hi0 / step) * step
  const y = (v: number) => BOT - ((v - lo) / (hi - lo || 1)) * (BOT - TOP)
  const x = (i: number) => (i / (p.length - 1)) * 900
  const line = p.map((pt, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(pt.v).toFixed(1)).join(' ')
  const ticks: number[] = []; for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v)
  const first = p[0]!.v, last = p[p.length - 1]!.v
  let iHi = 0, iLo = 0; p.forEach((pt, i) => { if (pt.v > p[iHi]!.v) iHi = i; if (pt.v < p[iLo]!.v) iLo = i })
  const n = 5, dates = Array.from({ length: n }, (_, k) => Math.round((k / (n - 1)) * (p.length - 1)))
  return { p, line, area: line + ' L900 ' + H + ' L0 ' + H + ' Z', y, x, ticks, dates, hi: iHi, lo: iLo, dp: step < 1 ? 2 : 0,
    cy: showCost.value && avg.value ? y(avg.value) : null, up: last >= (mk.value?.base ?? first), from: p[0]!.t, to: p[p.length - 1]!.t, first }
})
const pct = (v: number) => (v / H) * 100 + '%'
const tick = (t: string) => { const intraday = t.length > 10, d = new Date(intraday ? t : t + 'T00:00:00Z'); return intraday && range.value === '1D' ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-GB', range.value === '5Y' || range.value === '1Y' ? { month: 'short', year: '2-digit', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' }) }
const hover = ref<number | null>(null)
function move(e: MouseEvent | TouchEvent) {
  const c = chart.value; if (!c) return
  const el = e.currentTarget as HTMLElement, r = el.getBoundingClientRect()
  const cx = 'touches' in e ? e.touches[0]!.clientX : e.clientX
  hover.value = Math.max(0, Math.min(c.p.length - 1, Math.round(((cx - r.left) / r.width) * (c.p.length - 1))))
}
const tip = computed(() => {
  const c = chart.value, i = hover.value
  if (!c || i == null) return null
  const pt = c.p[i]!, ch = pt.v - c.first
  return { left: (i / (c.p.length - 1)) * 100, top: c.y(pt.v), when: pt.t.length > 10 ? new Date(pt.t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : fmtD(pt.t), price: pt.v, ch, chp: (ch / c.first) * 100,
    worth: qty.value != null ? pt.v * qty.value : null, gain: qty.value != null && avg.value ? (pt.v - avg.value) * qty.value : null }
})
const fmtD = (t: string) => new Date(t.length > 10 ? t : t + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const change = computed(() => { const p = mk.value?.points as { v: number }[] | undefined; const b = mk.value?.base as number | null; const last = mk.value?.quote?.price ?? p?.[p.length - 1]?.v; return b && last != null ? { v: last - b, pct: ((last - b) / b) * 100 } : null })
const RLABEL: Record<string, string> = { '1D': 'today', '1W': 'past week', '1M': 'past month', '3M': 'past 3 months', YTD: 'this year', '1Y': 'past year', '5Y': 'past 5 years' }
</script>
<template>
  <div class="hp">
    <NuxtLink :to="back" class="crumb">← Holdings</NuxtLink>
    <p v-if="error" class="card mut">{{ (error as any)?.data?.data?.error?.message ?? 'Could not open this holding.' }}</p>
    <template v-else-if="data">
      <div class="hd">
        <span class="mut sm">{{ [mk?.exchange, mk ? KIND[mk.kind] ?? mk.kind : null, mk?.sector].filter(Boolean).join(' · ') || symbol }}</span>
        <h1>{{ data.name }} <em>{{ symbol }}</em></h1>
        <div class="pr"><b class="px">{{ mk?.quote ? usd(mk.quote.price) : '—' }}</b>
          <span v-if="change" class="ch" :class="{ dn: change.v < 0 }">{{ change.v >= 0 ? '▲' : '▼' }} {{ usd(Math.abs(change.v)) }} ({{ change.pct >= 0 ? '+' : '' }}{{ change.pct.toFixed(2) }}%) {{ RLABEL[range] }}</span>
          <span v-if="mk?.quote" class="mut sm">· {{ mk.quote.live ? 'Live' : 'Last close' }} · {{ new Date(mk.quote.as_of).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }}</span></div>
      </div>
      <section v-if="mk" class="card">
        <div class="rg"><button v-for="k in ['1D', '1W', '1M', '3M', 'YTD', '1Y', '5Y']" :key="k" type="button" :class="{ on: range === k }" @click="range = k">{{ k }}</button><span v-if="pending" class="mut sm">Loading…</span></div>
        <span v-if="chart" class="mut sm">{{ fmtD(chart.from) }} – {{ fmtD(chart.to) }}</span>
        <div v-if="chart" class="cw" @mousemove="move" @touchmove.passive="move" @mouseleave="hover = null" @touchend="hover = null">
          <svg viewBox="0 0 900 240" preserveAspectRatio="none" class="cv" role="img" :aria-label="symbol + ' price, ' + RLABEL[range]">
            <defs><linearGradient id="hg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2675b0" stop-opacity=".18" /><stop offset="1" stop-color="#2675b0" stop-opacity="0" /></linearGradient></defs>
            <g stroke="rgba(15,17,21,.07)"><line v-for="t in chart.ticks" :key="t" x1="0" x2="900" :y1="chart.y(t)" :y2="chart.y(t)" vector-effect="non-scaling-stroke" /></g>
            <path :d="chart.area" fill="url(#hg)" /><path :d="chart.line" fill="none" :stroke="chart.up ? '#0c1a2e' : '#b42318'" stroke-width="1.6" vector-effect="non-scaling-stroke" />
            <line v-if="chart.cy != null" x1="0" x2="900" :y1="chart.cy" :y2="chart.cy" stroke="#1c547d" stroke-dasharray="6 5" vector-effect="non-scaling-stroke" />
            <line v-if="tip" :x1="tip.left * 9" :x2="tip.left * 9" y1="0" y2="240" stroke="rgba(15,17,21,.35)" vector-effect="non-scaling-stroke" />
          </svg>
          <span v-for="t in chart.ticks" :key="'y' + t" class="yl" :style="{ top: pct(chart.y(t)) }">{{ usd(t, chart.dp) }}</span>
          <span v-if="chart.cy != null" class="cl" :style="{ top: pct(chart.cy) }">Your average cost {{ usd(avg) }}</span>
          <span class="mx hi" :style="{ left: (chart.hi / (chart.p.length - 1)) * 100 + '%', top: pct(chart.y(chart.p[chart.hi]!.v)) }">High {{ usd(chart.p[chart.hi]!.v) }}</span>
          <span class="mx lo" :style="{ left: (chart.lo / (chart.p.length - 1)) * 100 + '%', top: pct(chart.y(chart.p[chart.lo]!.v)) }">Low {{ usd(chart.p[chart.lo]!.v) }}</span>
          <template v-if="tip">
            <i class="dot" :style="{ left: tip.left + '%', top: pct(tip.top) }" />
            <div class="tt" :class="{ flip: tip.left > 62 }" :style="{ left: tip.left + '%' }">
              <span class="mut">{{ tip.when }}</span><b>{{ usd(tip.price) }}</b>
              <span :class="tip.ch >= 0 ? 'up' : 'dn'">{{ tip.ch >= 0 ? '+' : '−' }}{{ usd(Math.abs(tip.ch)) }} ({{ tip.chp >= 0 ? '+' : '' }}{{ tip.chp.toFixed(2) }}%) since {{ fmtD(chart.from) }}</span>
              <template v-if="tip.worth != null"><span class="sep" />Your {{ qty!.toLocaleString('en-US', { maximumFractionDigits: 4 }) }} units: <b class="w">{{ money(tip.worth) }}</b><span v-if="tip.gain != null" :class="tip.gain >= 0 ? 'up' : 'dn'">{{ tip.gain >= 0 ? '+' : '−' }}{{ money(Math.abs(tip.gain)) }} on cost</span></template>
            </div>
          </template>
          <div class="xl"><span v-for="i in chart.dates" :key="i" :style="{ left: (i / (chart.p.length - 1)) * 100 + '%' }">{{ tick(chart.p[i]!.t) }}</span></div>
        </div>
        <div v-if="chart" class="cf"><label v-if="avg" class="mut sm"><input v-model="showCost" type="checkbox"> Show my average cost</label></div>
        <p v-else class="mut">No price history for this range yet.</p>
      </section>
      <p v-else class="card mut">Live prices aren't available for {{ symbol }}. Your position below uses the value from {{ pos[0]?.platform ?? 'your account' }}.</p>
      <div class="k4">
        <div><span>Your value</span><b>{{ money(value) }}</b><em>{{ qty != null ? qty.toLocaleString('en-US', { maximumFractionDigits: 4 }) + ' units' : '' }}</em></div>
        <div><span>Gain</span><b :class="{ up: (gain ?? 0) >= 0, dn: (gain ?? 0) < 0 }">{{ gain == null ? '—' : (gain >= 0 ? '+' : '−') + money(Math.abs(gain)) }}</b><em>{{ gain != null && cost ? (gain >= 0 ? '+' : '') + ((gain / cost) * 100).toFixed(1) + '% on cost' : 'no cost recorded' }}</em></div>
        <div><span>Cost</span><b>{{ money(cost) }}</b><em>{{ avg ? 'average ' + usd(avg) + ' a unit' : '' }}</em></div>
        <div><span>Share of your investments</span><b>{{ share != null ? (share < 1 ? share.toFixed(1) : Math.round(share)) + '%' : '—' }}</b><em>{{ data.invested ? 'of ' + money(data.invested) : '' }}</em></div>
      </div>
      <div class="g2">
        <section class="card">
          <h3>Where you hold it</h3>
          <div v-for="p in pos" :key="p.id" class="lot"><span><b>{{ p.platform ?? 'Held directly' }}</b><em>{{ [p.account, CAT[p.category]].filter(Boolean).join(' · ') }}</em></span><span class="mut">{{ p.qty != null ? p.qty.toLocaleString('en-US', { maximumFractionDigits: 4 }) + ' units' : '' }}</span><span class="mut">{{ p.cost != null ? money(p.cost, p.currency) + ' cost' : '' }}</span><b>{{ money(p.value, p.currency) }}</b></div>
          <p class="mut sm">{{ pos.some((p) => p.connected) ? 'Updated by itself from ' + [...new Set(pos.filter((p) => p.connected).map((p) => p.platform))].join(' and ') + ', read-only. Buy or sell it with them.' : 'Values as last updated.' }}</p>
        </section>
        <section class="card">
          <h3>About</h3>
          <div class="kv"><div><span>Type</span><b>{{ mk ? (KIND[mk.kind] ?? mk.kind) + (mk.sector ? ' · ' + mk.sector : '') : '—' }}</b></div>
            <div><span>52-week range</span><b>{{ mk?.year ? usd(mk.year.low) + ' – ' + usd(mk.year.high) : '—' }}</b></div>
            <div><span>Past year</span><b :class="{ up: (mk?.year?.change_pct ?? 0) >= 0, dn: (mk?.year?.change_pct ?? 0) < 0 }">{{ mk?.year?.change_pct != null ? (mk.year.change_pct >= 0 ? '+' : '') + mk.year.change_pct.toFixed(1) + '%' : '—' }}</b></div>
            <div><span>Today</span><b :class="{ up: (mk?.quote?.change_pct ?? 0) >= 0, dn: (mk?.quote?.change_pct ?? 0) < 0 }">{{ mk?.quote?.change_pct != null ? (mk.quote.change_pct >= 0 ? '+' : '') + mk.quote.change_pct.toFixed(2) + '%' : '—' }}</b></div></div>
        </section>
      </div>
      <p class="mut sm">Prices may be delayed and are for information only. Aidi doesn't recommend buying or selling.</p>
    </template>
  </div>
</template>
<style scoped>
.hp { display: flex; flex-direction: column; gap: 14px; max-width: 1120px; }
.crumb { font-size: 13px; color: var(--c-muted); text-decoration: none; } .crumb:hover { color: var(--c-ink); }
.mut { color: var(--c-muted); } .sm { font-size: 12.5px; } .card { margin: 0; } .card h3 { margin: 0 0 8px; font-size: 15px; }
.hd h1 { margin: 2px 0 4px; font-size: 32px; letter-spacing: -.02em; } .hd h1 em { font-style: normal; font-size: 15px; color: var(--c-muted); font-weight: 400; margin-left: 6px; }
.pr { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; } .px { font-size: 38px; font-weight: 600; letter-spacing: -.02em; font-variant-numeric: tabular-nums; } .ch { font-size: 14px; color: var(--c-blue-deep); } .ch.dn { color: var(--c-danger); }
.rg { display: flex; gap: 4px; align-items: center; margin-bottom: 4px; } .rg button { font: inherit; font-size: 13px; padding: 6px 12px; background: none; border: 0; color: var(--c-muted); cursor: pointer; } .rg button.on { background: var(--c-paper-2); color: var(--c-ink); }
.cw { position: relative; margin: 10px 74px 26px 0; cursor: crosshair; touch-action: pan-y; }
.cv { width: 100%; height: 240px; display: block; }
.yl { position: absolute; right: -74px; transform: translateY(-50%); font-size: 11.5px; color: var(--c-muted); font-variant-numeric: tabular-nums; width: 68px; }
.cl { position: absolute; right: 6px; transform: translateY(-120%); font-size: 11.5px; color: var(--c-blue-deep); background: rgba(255,255,255,.85); padding: 0 4px; pointer-events: none; }
.mx { position: absolute; transform: translate(-50%, -150%); font-size: 11px; color: var(--c-muted); white-space: nowrap; pointer-events: none; background: rgba(255,255,255,.8); padding: 0 3px; } .mx.lo { transform: translate(-50%, 60%); }
.xl { position: absolute; left: 0; right: 0; bottom: -22px; height: 16px; } .xl span { position: absolute; transform: translateX(-50%); font-size: 11.5px; color: var(--c-muted); white-space: nowrap; } .xl span:first-child { transform: none; } .xl span:last-child { transform: translateX(-100%); }
.dot { position: absolute; width: 9px; height: 9px; border-radius: 50%; background: var(--c-navy); border: 2px solid #fff; box-shadow: 0 0 0 1px var(--c-navy); transform: translate(-50%, -50%); pointer-events: none; }
.tt { position: absolute; top: 4px; margin-left: 12px; background: #fff; border: 1px solid var(--c-rule-strong); box-shadow: 0 6px 20px rgba(15,17,21,.12); padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; font-size: 12.5px; min-width: 230px; pointer-events: none; z-index: 2; }
.tt.flip { margin-left: 0; transform: translateX(calc(-100% - 12px)); } .tt b { font-size: 16px; } .tt b.w { font-size: 14px; display: inline; } .tt .sep { border-top: 1px solid var(--c-rule); margin: 6px 0 4px; } .cf { margin-top: 6px; } .cf input { vertical-align: middle; }
.k4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; } .k4 > div { background: #fff; border: 1px solid var(--c-rule-strong); padding: 14px 16px; }
.k4 span { display: block; font-size: 12px; color: var(--c-muted); } .k4 b { display: block; font-size: 22px; margin: 2px 0; font-variant-numeric: tabular-nums; } .k4 em { font-style: normal; font-size: 12px; color: var(--c-blue-deep); }
.up { color: var(--c-blue-deep); } .dn { color: var(--c-danger); }
.g2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }
.lot { display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto; gap: 16px; padding: 10px 0; border-top: 1px solid var(--c-rule); font-size: 13.5px; align-items: center; } .lot em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); }
.kv div { display: flex; justify-content: space-between; padding: 9px 0; border-top: 1px solid var(--c-rule); font-size: 13.5px; } .kv span { color: var(--c-muted); }
@media (max-width: 900px) { .k4 { grid-template-columns: 1fr 1fr; } .g2 { grid-template-columns: 1fr; } .lot { grid-template-columns: minmax(0, 1fr) auto; } .lot > span.mut { display: none; } .px { font-size: 30px; } }
</style>
