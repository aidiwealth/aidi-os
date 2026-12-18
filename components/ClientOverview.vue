<script setup lang="ts">
import { shortAmount } from '~/shared/compact'
import { RISK_LEVELS, type RiskFit } from '~/shared/risk'
// The Overview of a wealth client's portal: net worth over time, what needs them, what they own and where, their risk
// level, their goals, recent activity and deal flow. Everything comes from the portal's own data; nothing is invented.
// While that data loads (loading), the same layout shows as a shimmer.
interface Sum { totals: { net_worth: number; invested: number; cash: number; cost: number; gain: number }; by_class: { label: string; value: number }[]; by_platform: { label: string; value: number }[]; history?: { m: string; v: number }[]; daily?: { d: string; v: number }[]; risk: RiskFit; brokerages?: { institution: string | null; last_sync: string | null }[] }
interface Deal { id: string; company: string; title: string; sector: string | null; stage: string | null; min_investment: number | null; closes_at: string | null; closed?: boolean; my_status?: string | null }
const props = defineProps<{
  loading?: boolean; s?: Sum | null; client?: { name: string; risk_profile: string | null; risk_set_by: string | null; risk_set_at: string | null } | null
  liquid?: number; deals?: Deal[]; statements?: { id: string; label: string; ending: number; published_at?: string | null }[]
  docs?: { id: string; title: string; status: string; requires_signature?: boolean; has_signed: boolean; created_at: string }[]
  fees?: { id: string; number: string; amount: number; currency: string; status: string; paid_on: string | null; pay_url?: string | null }[]
  preview?: boolean; closes?: (id: string) => string
}>()
const emit = defineEmits<{ tab: [t: string]; sign: [id: string]; saved: [] }>()
const usd = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(v)
const short = (v: number) => shortAmount(v)
const pct = (v: number, t: number) => (t ? (v / t) * 100 : 0)
const pctTxt = (p: number) => (p >= 10 ? Math.round(p) + '%' : p >= 0.1 ? p.toFixed(1) + '%' : p > 0 ? '<0.1%' : '0%')
const day = (s: string) => new Date(s.length === 10 ? s + 'T00:00:00Z' : s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const CALL = 'https://cal.com/joinaidi/30min'

// Net worth over time: daily points for 1M, 3M and 1Y, month ends for All.
const range = ref<'1M' | '3M' | '1Y' | 'All'>('3M')
const series = computed(() => {
  const s = props.s; if (!s) return [] as { x: string; v: number }[]
  if (range.value === 'All') return (s.history ?? []).map((h) => ({ x: h.m + '-01', v: h.v }))
  const days = range.value === '1M' ? 31 : range.value === '3M' ? 92 : 366
  const from = new Date(Date.now() - days * 86400e3).toISOString().slice(0, 10)
  return (s.daily ?? []).filter((d) => d.d >= from).map((d) => ({ x: d.d, v: d.v }))
})
const change = computed(() => { const a = series.value; if (a.length < 2) return null; const d = a[a.length - 1]!.v - a[0]!.v; return { d, p: a[0]!.v ? (d / a[0]!.v) * 100 : 0 } })
const W = 700, H = 150
const path = computed(() => {
  const a = series.value; if (a.length < 2) return { line: '', area: '' }
  const vs = a.map((p) => p.v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || Math.abs(hi) * 0.02 || 1
  const pts = a.map((p, i) => [(i / (a.length - 1)) * W, 12 + (1 - (p.v - lo) / span) * (H - 30)] as const)
  const line = pts.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1)).join(' ')
  return { line, area: line + ` L${W},${H} L0,${H} Z` }
})
const rangeLabel = computed(() => ({ '1M': 'in the last month', '3M': 'in 3 months', '1Y': 'in the last year', All: 'since we started tracking' })[range.value])

// What needs the client: risk outside their plan, papers to sign, invoices to pay, a new statement.
const todo = computed(() => {
  const out: { icon: string; warn?: boolean; title: string; text: string; act: string; go: () => void }[] = []
  const r = props.s?.risk
  if (r?.over_high && r.max_high_pct != null) out.push({ icon: 'gauge', warn: true, title: `High-risk assets are ${Math.round(r.high_pct)}% of your wealth`, text: `Your ${r.label} plan allows up to ${r.max_high_pct}%. Review it with your adviser.`, act: 'Review', go: () => { riskOpen.value = true } })
  else if (r?.over.length) out.push({ icon: 'gauge', warn: true, title: `${r.over.length} holding${r.over.length === 1 ? ' is' : 's are'} riskier than your plan`, text: 'Talk to your adviser about what to do.', act: 'Review', go: () => { riskOpen.value = true } })
  for (const d of (props.docs ?? []).filter((x) => x.status === 'sent' && x.requires_signature !== false && !x.has_signed).slice(0, 2)) out.push({ icon: 'sign', title: 'Sign: ' + d.title, text: 'Sent ' + day(d.created_at) + ' · takes a couple of minutes', act: 'Sign', go: () => emit('tab', 'docs') })
  const due = (props.fees ?? []).filter((f) => !['paid', 'void', 'cancelled', 'written_off'].includes(f.status))
  if (due.length) out.push({ icon: 'billing', title: due.length === 1 ? 'Invoice ' + due[0]!.number + ' is due' : due.length + ' invoices are due', text: due.length === 1 ? new Intl.NumberFormat('en-US', { style: 'currency', currency: due[0]!.currency, maximumFractionDigits: 0 }).format(due[0]!.amount) : 'See your invoices', act: due.length === 1 && due[0]!.pay_url ? 'Pay' : 'Open', go: () => emit('tab', 'billing') })
  const st = props.statements?.[0]
  if (st && (!st.published_at || Date.now() - new Date(st.published_at).getTime() < 45 * 86400e3)) out.push({ icon: 'documents', title: st.label + ' statement is ready', text: 'Ending value ' + short(st.ending), act: 'Open', go: () => emit('tab', 'statements') })
  return out.slice(0, 4)
})

// What they own: the largest classes, the rest together; private stakes against what can be used.
const SHADE = ['#13294b', '#2f5f9a', '#5b8cc6', '#8eb0db', '#b9cde8', '#dbe5f2']
const classes = computed(() => {
  const all = [...(props.s?.by_class ?? [])].sort((a, b) => b.value - a.value)
  const top = all.length > 6 ? all.slice(0, 5) : all, rest = all.length > 6 ? all.slice(5) : []
  const list = rest.length ? [...top, { label: rest.length + ' more', value: rest.reduce((a, x) => a + x.value, 0) }] : top
  return list.map((c, i) => ({ ...c, color: SHADE[i]! }))
})
const total = computed(() => classes.value.reduce((a, x) => a + x.value, 0))
const arcs = computed(() => { let off = 0; return classes.value.map((c) => { const len = pct(c.value, total.value); const a = { color: c.color, dash: `${Math.max(len - (len > 1 ? 0.4 : 0), 0.0001)} ${100 - len + (len > 1 ? 0.4 : 0)}`, off: -off }; off += len; return a }) })
const ready = computed(() => Math.max(0, Math.min(props.liquid ?? 0, props.s?.totals.net_worth ?? 0)))
const locked = computed(() => Math.max(0, (props.s?.totals.net_worth ?? 0) - ready.value))

// Where it is held.
const places = computed(() => {
  const all = props.s?.by_platform ?? [], top = all.slice(0, 5), rest = all.slice(5)
  return { top, rest: rest.length ? { n: rest.length, names: rest.slice(0, 3).map((r) => r.label).join(', '), value: rest.reduce((a, x) => a + x.value, 0) } : null, max: Math.max(1, ...all.map((p) => p.value)), n: all.length }
})
const initials = (s: string) => s.replace(/^Savings: |^Wallet \(/, '').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '·'

// Risk level.
const riskOpen = ref(false)
const levelIdx = computed(() => RISK_LEVELS.findIndex((l) => l.code === props.client?.risk_profile))
const SHORT: Record<string, string> = { conservative: 'Cons.', moderately_conservative: 'Mod. cons.', moderate: 'Moderate', growth: 'Growth', aggressive: 'Aggr.' }

// Goals from the financial plan; ready-to-use money counted towards them in date order.
const { data: plan } = useLazyFetch<{ profile?: { goals?: { name: string; target?: number | string; by?: string }[] } }>('/api/w/plan', { key: 'w-plan-ov', immediate: !props.preview, server: false })
const goals = computed(() => {
  let left = ready.value
  return [...(plan.value?.profile?.goals ?? [])].filter((g) => Number(g.target) > 0).sort((a, b) => String(a.by ?? '9999').localeCompare(String(b.by ?? '9999'))).slice(0, 4)
    .map((g) => { const t = Number(g.target), have = Math.min(left, t); left -= have; return { name: g.name, by: g.by, target: t, have, p: pct(have, t) } })
})

// Recent activity: statements, documents, invoices paid and account syncs.
const activity = computed(() => {
  const a: { at: string; icon: string; text: string; sub?: string }[] = []
  for (const s of props.statements ?? []) if (s.published_at) a.push({ at: s.published_at, icon: 'documents', text: s.label + ' statement issued', sub: short(s.ending) })
  for (const d of props.docs ?? []) a.push({ at: d.created_at, icon: 'sign', text: d.has_signed ? d.title + ' signed' : d.status === 'sent' ? d.title + ' sent for signature' : d.title })
  for (const f of props.fees ?? []) if (f.paid_on) a.push({ at: f.paid_on, icon: 'billing', text: 'Invoice ' + f.number + ' paid', sub: new Intl.NumberFormat('en-US', { style: 'currency', currency: f.currency, maximumFractionDigits: 0 }).format(f.amount) })
  for (const b of props.s?.brokerages ?? []) if (b.last_sync) a.push({ at: b.last_sync, icon: 'banking', text: (b.institution ?? 'Brokerage') + ' synced' })
  return a.sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, 5)
})
</script>

<template>
  <!-- Loading: the same layout, shimmering. -->
  <div v-if="loading || !s" class="ov ld" aria-busy="true" aria-label="Loading your overview">
    <div class="hero"><div class="card"><i class="sk w30" /><i class="sk big" /><i class="sk w20" /><i class="sk chart" /><div class="spl"><i v-for="n in 3" :key="n" class="sk blk" /></div></div>
      <div class="card"><i class="sk w30" /><div v-for="n in 3" :key="n" class="skr"><i class="sk sq" /><span><i class="sk w70" /><i class="sk w50" /></span></div></div></div>
    <div class="g3"><div v-for="n in 3" :key="n" class="card"><i class="sk w30" /><i class="sk ring" /><i v-for="m in 4" :key="m" class="sk line" /></div></div>
    <div class="g2"><div v-for="n in 2" :key="n" class="card"><i class="sk w30" /><i v-for="m in 4" :key="m" class="sk line" /></div></div>
  </div>

  <div v-else class="ov">
    <div class="hero">
      <div class="card nw" data-tour="summary">
        <div class="hh"><span class="k">Net worth · in US dollars</span><div class="seg" role="tablist"><button v-for="r in (['1M', '3M', '1Y', 'All'] as const)" :key="r" :class="{ on: range === r }" @click="range = r">{{ r }}</button></div></div>
        <div class="big">{{ usd(s.totals.net_worth) }}</div>
        <div v-if="change" class="chg" :class="change.d >= 0 ? 'up' : 'dn'">{{ change.d >= 0 ? '▲' : '▼' }} {{ usd(Math.abs(change.d)) }} ({{ Math.abs(change.p).toFixed(2) }}%) {{ rangeLabel }}</div>
        <div v-else class="chg mut">Your history builds up as we value your wealth each day.</div>
        <svg v-if="path.line" class="chart" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img" aria-label="Net worth over time"><defs><linearGradient id="ovf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f5f9a" stop-opacity=".16" /><stop offset="1" stop-color="#2f5f9a" stop-opacity="0" /></linearGradient></defs>
          <g stroke="#eef1f4" vector-effect="non-scaling-stroke"><line x1="0" y1="30" :x2="W" y2="30" /><line x1="0" y1="75" :x2="W" y2="75" /><line x1="0" y1="120" :x2="W" y2="120" /></g>
          <path :d="path.area" fill="url(#ovf)" /><path :d="path.line" fill="none" stroke="#13294b" stroke-width="2" vector-effect="non-scaling-stroke" /></svg>
        <div v-else class="chart empty" />
        <div class="spl">
          <div><span class="k"><AppIcon name="analytics" class="ic" />Invested</span><b>{{ usd(s.totals.invested) }}</b><em :class="s.totals.gain >= 0 ? 'up' : 'dn'">{{ s.totals.gain >= 0 ? '+' : '−' }}{{ short(Math.abs(s.totals.gain)) }} on cost</em></div>
          <div><span class="k"><AppIcon name="banking" class="ic" />Cash &amp; savings</span><b>{{ usd(s.totals.cash) }}</b><em>banks and savings</em></div>
          <div><span class="k"><AppIcon name="wallet" class="ic" />Ready to use</span><b>{{ usd(ready) }}</b><em>all but private stakes and property</em></div>
        </div>
      </div>

      <div class="card nx">
        <div class="hh"><h3>For you</h3><span v-if="todo.length" class="mut sm">{{ todo.length }} thing{{ todo.length === 1 ? '' : 's' }}</span></div>
        <ol v-if="todo.length"><li v-for="t in todo" :key="t.title"><span class="ib" :class="{ warn: t.warn }"><AppIcon :name="t.icon" /></span><span class="tx"><b>{{ t.title }}</b><em>{{ t.text }}</em></span><button class="go" @click="t.go()">{{ t.act }} →</button></li></ol>
        <div v-else class="done"><span class="ib ok"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span><span><b>You're all set</b><em>Nothing needs you right now.</em></span></div>
        <div class="adv"><span class="ib"><AppIcon name="meetings" /></span><span class="tx"><b>Your adviser</b><em>Aidi Wealth team · replies within a day</em></span><a class="btn secondary sm" :href="CALL" target="_blank" rel="noopener">Book a call</a></div>
      </div>
    </div>

    <div class="g3">
      <div class="card own">
        <div class="hh"><h3>What you own</h3><span class="mut sm">{{ s.by_class.length }} class{{ s.by_class.length === 1 ? '' : 'es' }}</span></div>
        <template v-if="total > 0">
          <div class="dn2"><svg viewBox="0 0 42 42" class="ring" role="img" aria-label="By asset class"><circle cx="21" cy="21" r="15.9" fill="none" stroke="#eef1f4" stroke-width="5.5" />
              <circle v-for="(a, i) in arcs" :key="i" cx="21" cy="21" r="15.9" fill="none" :stroke="a.color" stroke-width="5.5" :stroke-dasharray="a.dash" :stroke-dashoffset="a.off" transform="rotate(-90 21 21)" />
              <text x="21" y="21.5" text-anchor="middle" font-size="5" font-weight="600" fill="#0c1a2e">{{ short(total) }}</text><text x="21" y="26.5" text-anchor="middle" font-size="2.7" fill="#6e737b">total</text></svg>
            <div class="pr"><span class="k">Private vs. ready to use</span><span class="lq"><i :style="{ width: pct(locked, locked + ready) + '%' }" /><i :style="{ width: pct(ready, locked + ready) + '%' }" /></span><span class="mut sm">Private {{ short(locked) }} · Ready {{ short(ready) }}</span></div></div>
          <div class="leg"><template v-for="c in classes" :key="c.label"><i :style="{ background: c.color }" /><span>{{ c.label }}</span><span class="p">{{ pctTxt(pct(c.value, total)) }}</span><span class="v">{{ short(c.value) }}</span></template></div>
        </template>
        <EmptyState v-else compact icon="wallet" title="Nothing recorded yet" text="Link an account or ask your adviser to add what you own." />
      </div>

      <div class="card hold">
        <div class="hh"><h3>Where it is held</h3><button v-if="places.n" class="lk" @click="emit('tab', 'accounts')">All {{ places.n }} →</button></div>
        <div v-for="p in places.top" :key="p.label" class="r"><span class="av">{{ initials(p.label) }}</span><span class="nm"><b>{{ p.label }}</b><em>{{ pctTxt(pct(p.value, s.totals.net_worth)) }} of your wealth</em></span><span class="bar"><i :style="{ width: Math.max(2, pct(p.value, places.max)) + '%' }" /></span><span class="v">{{ short(p.value) }}</span></div>
        <div v-if="places.rest" class="r"><span class="av">+{{ places.rest.n }}</span><span class="nm"><b>{{ places.rest.n }} more</b><em>{{ places.rest.names }}{{ places.rest.n > 3 ? '…' : '' }}</em></span><span class="bar"><i :style="{ width: Math.max(2, pct(places.rest.value, places.max)) + '%' }" /></span><span class="v">{{ short(places.rest.value) }}</span></div>
        <EmptyState v-if="!places.n" compact icon="banking" title="No accounts yet" text="Accounts you link show here." />
      </div>

      <div class="card risk" :data-tour="client?.risk_profile ? 'risk' : undefined">
        <div class="hh"><h3>Risk level</h3><button v-if="client?.risk_profile" class="lk" @click="riskOpen = !riskOpen">{{ riskOpen ? 'Close' : 'Change' }}</button></div>
        <div class="lvl">{{ s.risk.label || 'Not set' }}</div><div v-if="client?.risk_set_at" class="mut sm">Set {{ client.risk_set_by === 'client' ? 'by you' : 'with your adviser' }} on {{ day(client.risk_set_at) }}</div>
        <div class="sc"><span v-for="(l, i) in RISK_LEVELS" :key="l.code" :class="{ t: i === levelIdx }">{{ SHORT[l.code] }}</span></div>
        <template v-if="s.risk.max_high_pct != null">
          <div class="k mt">High-risk assets vs. your limit</div>
          <div class="lim"><span class="fill" :class="{ over: s.risk.over_high }" :style="{ width: Math.min(100, s.risk.high_pct) + '%' }" /><span class="cap" :style="{ left: s.risk.max_high_pct + '%' }"><em>{{ s.risk.max_high_pct }}% limit</em></span></div>
          <div class="rf"><span class="pill" :class="{ ok: !s.risk.over_high }">{{ Math.round(s.risk.high_pct) }}% · {{ s.risk.over_high ? 'above your limit' : 'within your limit' }}</span></div>
        </template>
        <p v-if="levelIdx >= 0" class="mut sm txt">{{ RISK_LEVELS[levelIdx]!.text }}</p>
      </div>
    </div>
    <RiskCard v-if="riskOpen && client" class="rco" :fit="s.risk" :set-by="client.risk_set_by" :set-at="client.risk_set_at" mode="client" :preview="preview" @saved="riskOpen = false; emit('saved')" />

    <div class="g2">
      <div class="card goal">
        <div class="hh"><h3>Your plan</h3><button class="lk" @click="emit('tab', 'plan')">Financial plan →</button></div>
        <template v-if="goals.length"><div v-for="g in goals" :key="g.name" class="gi"><div class="gl"><span><b>{{ g.name }}</b>{{ g.by ? ' · ' + g.by : '' }}</span><span><b>{{ short(g.have) }}</b> <span class="mut">of {{ short(g.target) }}</span></span></div><span class="bar"><i :style="{ width: Math.max(1, g.p) + '%' }" /></span></div>
          <p class="mut xs">Your ready-to-use money, counted towards your goals in date order. Private stakes are not counted.</p></template>
        <EmptyState v-else compact icon="forecast" title="No goals yet" text="Add your goals in your financial plan to track them here." />
      </div>
      <div class="card act">
        <div class="hh"><h3>Recent activity</h3><button class="lk" @click="emit('tab', 'statements')">Statements →</button></div>
        <div v-for="(a, i) in activity" :key="i" class="r"><span class="d">{{ day(a.at) }}</span><span class="ia"><AppIcon :name="a.icon" /></span><span>{{ a.text }}<span v-if="a.sub" class="mut"> · {{ a.sub }}</span></span></div>
        <EmptyState v-if="!activity.length" compact icon="updates" title="Nothing yet" text="Statements, documents and invoices show here as they happen." />
      </div>
    </div>

    <div v-if="deals?.length" class="card dfl">
      <div class="hh"><h3>Deal flow</h3><button class="lk" @click="emit('tab', 'deals')">See all {{ deals.length }} →</button></div>
      <div class="deals"><button v-for="d in deals.slice(0, 3)" :key="d.id" class="deal" @click="emit('tab', 'deals')"><span class="tg"><span v-if="d.sector" class="pill b">{{ d.sector }}</span><span v-if="d.stage" class="pill b">{{ d.stage }}</span><span v-if="d.my_status === 'interested' || d.my_status === 'invested'" class="pill ok">{{ d.my_status === 'invested' ? 'Invested' : 'Interested' }}</span></span>
        <b>{{ d.company ? d.company + ' · ' : '' }}{{ d.title }}</b><span class="ft"><span>{{ d.min_investment ? 'From ' + short(d.min_investment) : '' }}</span><span>{{ closes ? closes(d.id) : '' }}</span></span></button></div>
    </div>
  </div>
</template>

<style scoped>
.ov { display: flex; flex-direction: column; gap: 16px; }
.card { padding: 22px; min-width: 0; }
.hh { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; } .hh h3 { margin: 0; font-size: 15px; }
.k { font-size: 12px; color: var(--c-muted); display: inline-flex; align-items: center; gap: 6px; } .k .ic { width: 14px; height: 14px; }
.mut { color: var(--c-muted); } .sm { font-size: 12.5px; } .xs { font-size: 12px; margin: 12px 0 0; } .mt { margin-top: 18px; }
.up { color: #2e7d4f; } .dn { color: var(--c-danger); }
.lk, .go { background: none; border: 0; padding: 0; color: var(--c-blue-deep); font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap; } .lk:hover, .go:hover { text-decoration: underline; }
.hero { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); gap: 16px; }
.nw .hh { margin: 0; }
.seg { display: flex; gap: 4px; } .seg button { font: inherit; font-size: 12px; padding: 5px 9px; border: 1px solid var(--c-rule-strong); background: #fff; color: var(--c-ink-soft); cursor: pointer; } .seg button.on { background: #13294b; border-color: #13294b; color: #fff; }
.big { font-size: 42px; font-weight: 600; letter-spacing: -.03em; margin: 8px 0 2px; font-variant-numeric: tabular-nums; } .chg { font-size: 13px; }
.chart { display: block; width: 100%; height: 150px; margin-top: 12px; } .chart.empty { background: linear-gradient(#fff 0 0) padding-box; border-bottom: 1px dashed var(--c-rule-strong); }
.spl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--c-rule); margin-top: 14px; } .spl > div { padding-top: 14px; display: flex; flex-direction: column; } .spl > div + div { padding-left: 18px; border-left: 1px solid var(--c-rule); }
.spl b { font-size: 19px; font-weight: 600; margin-top: 4px; font-variant-numeric: tabular-nums; } .spl em { font-style: normal; font-size: 12px; color: var(--c-muted); } .spl em.up { color: #2e7d4f; } .spl em.dn { color: var(--c-danger); }
.nx { display: flex; flex-direction: column; } .nx ol { list-style: none; margin: 0; padding: 0; }
.nx li { display: flex; gap: 12px; align-items: flex-start; padding: 12px 0; border-top: 1px solid var(--c-rule); } .nx li:first-child { border-top: 0; padding-top: 0; }
.ib { width: 30px; height: 30px; flex: none; display: grid; place-items: center; background: #eef2f7; color: #13294b; } .ib :deep(svg), .ib svg { width: 16px; height: 16px; }
.ib.warn { background: #fbeee9; color: var(--c-danger); } .ib.ok { background: #e8f3ec; color: #2e7d4f; }
.tx { flex: 1; min-width: 0; } .tx b, .done b { display: block; font-size: 13.5px; font-weight: 600; } .tx em, .done em { display: block; font-style: normal; font-size: 12.5px; color: var(--c-muted); margin-top: 2px; }
.done { display: flex; gap: 12px; align-items: center; }
.adv { margin-top: auto; border-top: 1px solid var(--c-rule); padding-top: 16px; display: flex; gap: 12px; align-items: center; } .nx ol + .adv, .done + .adv { margin-top: auto; } .nx > .adv { margin-top: auto; }
.nx ol, .done { margin-bottom: 16px; }
.adv .btn { text-decoration: none; }
.g3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; } .g2 { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 16px; }
.dn2 { display: flex; gap: 18px; align-items: center; } .ring { width: 124px; height: 124px; flex: none; }
.pr { flex: 1; display: flex; flex-direction: column; gap: 8px; min-width: 0; } .lq { display: flex; height: 10px; background: #eef1f4; } .lq i:first-child { background: #13294b; } .lq i:last-child { background: #8eb0db; }
.leg { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; gap: 9px 10px; align-items: center; font-size: 13px; margin-top: 16px; } .leg i { width: 9px; height: 9px; } .leg .p { color: var(--c-muted); font-size: 12px; text-align: right; } .leg .v { text-align: right; font-weight: 500; font-variant-numeric: tabular-nums; }
.hold .r { display: grid; grid-template-columns: 30px minmax(0, 1fr) 56px 64px; gap: 12px; align-items: center; padding: 9px 0; border-top: 1px solid var(--c-rule); font-size: 13.5px; } .hold .r:first-of-type { border-top: 0; padding-top: 0; }
.av { width: 30px; height: 30px; background: #eef2f7; color: #13294b; font-size: 11px; font-weight: 600; display: grid; place-items: center; }
.nm { min-width: 0; } .nm b { display: block; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .nm em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar { display: block; height: 6px; background: #eef1f4; } .bar i { display: block; height: 100%; background: #2f5f9a; } .v { text-align: right; font-weight: 500; font-variant-numeric: tabular-nums; }
.lvl { font-size: 22px; font-weight: 600; }
.sc { display: flex; gap: 3px; margin: 16px 0 0; } .sc span { flex: 1; min-width: 0; height: 30px; background: #eef1f4; font-size: 10.5px; color: var(--c-muted); display: flex; align-items: flex-end; padding: 0 0 4px 5px; white-space: nowrap; overflow: hidden; }
.sc span.t { background: #dfe9f6; box-shadow: inset 0 0 0 2px #13294b; color: #13294b; font-weight: 600; }
.lim { position: relative; height: 12px; background: #eef1f4; margin: 8px 0 22px; } .lim .fill { position: absolute; inset: 0 auto 0 0; background: #2f5f9a; } .lim .fill.over { background: var(--c-danger); }
.lim .cap { position: absolute; top: -5px; bottom: -5px; width: 2px; background: #13294b; } .lim .cap em { position: absolute; top: 100%; left: 4px; font-style: normal; font-size: 10.5px; color: #13294b; white-space: nowrap; margin-top: 2px; }
.rf { display: flex; justify-content: space-between; align-items: center; }
.pill { font-size: 11.5px; padding: 3px 8px; background: #fbeee9; color: var(--c-danger); font-weight: 500; } .pill.ok { background: #e8f3ec; color: #2e7d4f; } .pill.b { background: #eef2f7; color: #13294b; }
.txt { margin: 14px 0 0; line-height: 1.5; }
.gi + .gi { margin-top: 14px; } .gl { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; } .gi .bar { height: 8px; margin-top: 6px; }
.act .r { display: flex; gap: 10px; align-items: center; padding: 10px 0; border-top: 1px solid var(--c-rule); font-size: 13.5px; } .act .r:first-of-type { border-top: 0; padding-top: 0; }
.act .d { width: 48px; flex: none; color: var(--c-muted); font-size: 12px; } .ia { width: 16px; height: 16px; flex: none; color: var(--c-muted); } .ia :deep(svg) { width: 16px; height: 16px; display: block; }
.deals { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.deal { text-align: left; font: inherit; color: inherit; background: #fff; border: 1px solid var(--c-rule-strong); padding: 16px; display: flex; flex-direction: column; cursor: pointer; } .deal:hover { border-color: #13294b; }
.deal .tg { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; } .deal b { font-size: 14px; line-height: 1.35; font-weight: 600; flex: 1; }
.deal .ft { display: flex; justify-content: space-between; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--c-rule); font-size: 12.5px; color: var(--c-muted); }
/* Loading shimmer */
.sk { display: block; height: 12px; background: linear-gradient(90deg, #e8ecf1 0%, #f6f8fb 40%, #e8ecf1 80%); background-size: 200% 100%; animation: shim 1.3s ease-in-out infinite; }
.sk.w20 { width: 20%; margin-top: 10px; } .sk.w30 { width: 30%; } .sk.w50 { width: 50%; margin-top: 6px; } .sk.w70 { width: 70%; } .sk.big { width: 45%; height: 40px; margin-top: 14px; }
.sk.chart { height: 150px; margin-top: 16px; } .sk.blk { height: 44px; } .ld .spl { gap: 18px; border: 0; } .ld .spl .sk { margin-top: 16px; }
.skr { display: flex; gap: 12px; margin-top: 18px; } .skr span { flex: 1; } .sk.sq { width: 30px; height: 30px; flex: none; }
.sk.ring { width: 124px; height: 124px; border-radius: 50%; margin: 18px 0; } .sk.line { margin-top: 12px; }
@keyframes shim { from { background-position: 100% 0; } to { background-position: -100% 0; } }
@media (prefers-reduced-motion: reduce) { .sk { animation: none; } }
@media (max-width: 1100px) { .g3 { grid-template-columns: 1fr 1fr; } .g3 > .risk { grid-column: 1 / -1; } }
@media (max-width: 860px) { .hero, .g2, .g3, .deals { grid-template-columns: 1fr; } .spl { grid-template-columns: 1fr; } .spl > div + div { padding-left: 0; border-left: 0; border-top: 1px solid var(--c-rule); margin-top: 12px; } .big { font-size: 34px; } }
</style>
