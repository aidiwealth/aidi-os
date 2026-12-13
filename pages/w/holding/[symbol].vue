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
// The chart: the price line, its area, and the average cost (the range stretches to show it).
const chart = computed(() => {
  const p = (mk.value?.points ?? []) as { t: string; v: number }[]
  if (p.length < 2) return null
  const vs = p.map((x) => x.v).concat(showCost.value && avg.value ? [avg.value] : [])
  const lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo || hi * 0.02 || 1) * 0.08
  const y = (v: number) => 230 - ((v - (lo - pad)) / (hi - lo + pad * 2)) * 210
  const line = p.map((x, i) => (i ? 'L' : 'M') + ((i / (p.length - 1)) * 900).toFixed(1) + ' ' + y(x.v).toFixed(1)).join(' ')
  const first = p[0]!.v, last = p[p.length - 1]!.v
  return { line, area: line + ' L900 240 L0 240 Z', cy: showCost.value && avg.value ? y(avg.value) : null, up: last >= (mk.value?.base ?? first), from: p[0]!.t, to: p[p.length - 1]!.t }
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
        <svg v-if="chart" viewBox="0 0 900 240" preserveAspectRatio="none" class="cv" role="img" :aria-label="symbol + ' price, ' + RLABEL[range]">
          <defs><linearGradient id="hg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2675b0" stop-opacity=".18" /><stop offset="1" stop-color="#2675b0" stop-opacity="0" /></linearGradient></defs>
          <g stroke="rgba(15,17,21,.06)"><line x1="0" x2="900" y1="60" y2="60" /><line x1="0" x2="900" y1="130" y2="130" /><line x1="0" x2="900" y1="200" y2="200" /></g>
          <path :d="chart.area" fill="url(#hg)" /><path :d="chart.line" fill="none" :stroke="chart.up ? '#0c1a2e' : '#b42318'" stroke-width="1.6" vector-effect="non-scaling-stroke" />
          <line v-if="chart.cy != null" x1="0" x2="900" :y1="chart.cy" :y2="chart.cy" stroke="#1c547d" stroke-dasharray="6 5" vector-effect="non-scaling-stroke" />
        </svg>
        <div v-if="chart" class="cf"><label v-if="avg" class="mut sm"><input v-model="showCost" type="checkbox"> Show my average cost{{ showCost ? ' (' + usd(avg) + ', dashed)' : '' }}</label></div>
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
.cv { width: 100%; height: 240px; display: block; margin-top: 8px; } .cf { margin-top: 6px; } .cf input { vertical-align: middle; }
.k4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; } .k4 > div { background: #fff; border: 1px solid var(--c-rule-strong); padding: 14px 16px; }
.k4 span { display: block; font-size: 12px; color: var(--c-muted); } .k4 b { display: block; font-size: 22px; margin: 2px 0; font-variant-numeric: tabular-nums; } .k4 em { font-style: normal; font-size: 12px; color: var(--c-blue-deep); }
.up { color: var(--c-blue-deep); } .dn { color: var(--c-danger); }
.g2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }
.lot { display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto; gap: 16px; padding: 10px 0; border-top: 1px solid var(--c-rule); font-size: 13.5px; align-items: center; } .lot em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); }
.kv div { display: flex; justify-content: space-between; padding: 9px 0; border-top: 1px solid var(--c-rule); font-size: 13.5px; } .kv span { color: var(--c-muted); }
@media (max-width: 900px) { .k4 { grid-template-columns: 1fr 1fr; } .g2 { grid-template-columns: 1fr; } .lot { grid-template-columns: minmax(0, 1fr) auto; } .lot > span.mut { display: none; } .px { font-size: 30px; } }
</style>
