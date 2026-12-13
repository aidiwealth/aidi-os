<script setup lang="ts">
// Goal calculator in plain language: what you're saving for, how much and by when, what you can put in, and how you
// invest (from the risk level). It answers "on track or not", shows bad / typical / good markets, and what to change.
// The return and fee behind it sit under "Show the numbers". An illustration only, not a forecast or advice.
const props = defineProps<{ start?: number | null; mine?: boolean; risk?: string | null; ai?: boolean }>()
type Goal = 'retire' | 'home' | 'edu' | 'safety' | 'grow'
type Mix = 'careful' | 'balanced' | 'adventurous'
const GOALS: [Goal, string, number, number][] = [['retire', 'Retirement', 750000, 25], ['home', 'A home', 150000, 5], ['edu', 'Children\'s education', 100000, 12], ['safety', 'Safety net', 30000, 2], ['grow', 'Just grow it', 0, 15]]
// Typical yearly return and how much it swings, per mix (before fees).
const MIX: Record<Mix, { l: string; r: number; v: number; d: string }> = {
  careful: { l: 'Careful', r: 4.5, v: 6, d: 'Mostly bonds and cash. Small ups and downs, slower growth.' },
  balanced: { l: 'Balanced', r: 6.5, v: 11, d: 'A mix of shares and bonds. Some ups and downs, steady growth over time.' },
  adventurous: { l: 'Adventurous', r: 8, v: 16, d: 'Mostly shares. Bigger ups and downs, more growth over time.' }
}
const MIXES = Object.keys(MIX) as Mix[]
const fromRisk = (r?: string | null): Mix => (!r ? 'balanced' : /conservative/.test(r) ? 'careful' : /growth|aggressive/.test(r) ? 'adventurous' : 'balanced')
const now = new Date().getFullYear()
const p = reactive({ goal: 'retire' as Goal, target: 750000, year: now + 25, monthly: 1000, start: Math.round(props.start ?? 0) || 0, mix: fromRisk(props.risk), fee: 0.75, rate: MIX[fromRisk(props.risk)].r, adv: false })
watch(() => p.mix, (m) => { p.rate = MIX[m].r })
function pick(g: Goal) { const x = GOALS.find((y) => y[0] === g)!; p.goal = g; if (x[2]) p.target = x[2]; p.year = now + x[3] }
const years = computed(() => Math.max(1, Math.min(50, (Number(p.year) || now) - now)))
// Grow month by month at a yearly rate after fees, adding the monthly amount.
function path(rate: number) {
  const mo = Number(p.monthly) || 0, g = (rate - (Number(p.fee) || 0)) / 100 / 12; let v = Number(p.start) || 0, paid = v; const out = [{ v, paid }]
  for (let y = 1; y <= years.value; y++) { for (let m = 0; m < 12; m++) { v = v * (1 + g) + mo; paid += mo } out.push({ v, paid }) }
  return out
}
// Bad and good markets: about a 1 in 10 chance of ending below or above (the swing narrows over longer periods).
const spreadFor = (y: number) => (1.2816 * MIX[p.mix].v) / Math.sqrt(Math.max(1, y))
const mid = computed(() => path(Number(p.rate)))
const lo = computed(() => path(Number(p.rate) - spreadFor(years.value)))
const hi = computed(() => path(Number(p.rate) + spreadFor(years.value)))
const end = (a: { v: number; paid: number }[]) => a[a.length - 1]!
const hasGoal = computed(() => p.goal !== 'grow' && Number(p.target) > 0)
const state = computed(() => (!hasGoal.value ? 'none' : end(lo.value).v >= p.target ? 'safe' : end(mid.value).v >= p.target ? 'ok' : 'short'))
// What it takes to reach the goal even in bad markets: the monthly amount, or the year.
const needMonthly = computed(() => {
  const g = (Number(p.rate) - spreadFor(years.value) - (Number(p.fee) || 0)) / 100 / 12, n = years.value * 12, k = Math.pow(1 + g, n), s0 = Number(p.start) || 0
  const m = g ? ((p.target - s0 * k) * g) / (k - 1) : (p.target - s0) / n
  return Math.max(0, Math.ceil(m / 50) * 50)
})
const needYear = computed(() => {
  for (let y = 1; y <= 50; y++) { const g = (Number(p.rate) - spreadFor(y) - (Number(p.fee) || 0)) / 100 / 12; let v = Number(p.start) || 0; for (let m = 0; m < y * 12; m++) v = v * (1 + g) + (Number(p.monthly) || 0); if (v >= p.target) return now + y }
  return null
})
const goalName = computed(() => (p.goal === 'grow' ? 'your money' : (GOALS.find((x) => x[0] === p.goal)?.[1] ?? 'your goal').toLowerCase()))
const usd = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Math.round(v))
const short = (v: number) => (Math.abs(v) >= 1e6 ? '$' + (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M' : '$' + Math.round(v / 1000) + 'k')
const you = computed(() => (props.mine === false ? 'they' : 'you'))
// The chart.
const W = 640, H = 236, L = 8, R = 8, T = 20, B = 26
// A round top and four round gridlines ($250k, $500k…), each labelled on the left.
const nice = (v: number) => { const e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 3 ? 3 : f <= 4 ? 4 : f <= 5 ? 5 : 10) * e }
const step = computed(() => nice(Math.max(1, end(hi.value).v, hasGoal.value ? p.target * 1.1 : 0) / 4))
const top = computed(() => step.value * 4)
const grid = computed(() => [1, 2, 3, 4].map((k) => k * step.value))
const tick = (v: number) => (v >= 1e6 ? '$' + (v / 1e6).toString().replace(/(\.\d\d)\d+$/, '$1') + 'M' : '$' + Math.round(v / 1000) + 'k')
// Labels at the right end (the typical value, the goal, what was put in), spaced so they never sit on each other.
const labels = computed(() => {
  const e = end(mid.value), a = [{ k: 'mid', y: Y(e.v) - 7, t: short(e.v), c: 'mt' }, { k: 'paid', y: Y(e.paid) + 14, t: 'What ' + you.value + ' put in', c: 'pt' }]
  if (hasGoal.value) a.push({ k: 'goal', y: Y(p.target) - 6, t: 'Goal ' + usd(p.target), c: 'gt' })
  a.sort((x, z) => x.y - z.y)
  const lo = T + 10, hiY = H - B - 6, gap = 14
  for (let i = 0; i < a.length; i++) a[i]!.y = Math.max(a[i]!.y, lo, i ? a[i - 1]!.y + gap : lo)
  for (let i = a.length - 1; i >= 0; i--) a[i]!.y = Math.min(a[i]!.y, i === a.length - 1 ? hiY : a[i + 1]!.y - gap)
  return a
})
const X = (i: number) => L + (i / years.value) * (W - L - R)
const Y = (v: number) => H - B - (Math.max(0, v) / top.value) * (H - T - B)
const pts = (a: { v: number; paid: number }[], k: 'v' | 'paid' = 'v') => a.map((r, i) => X(i).toFixed(1) + ',' + Y(r[k]).toFixed(1)).join(' ')
const band = computed(() => pts(hi.value) + ' ' + lo.value.map((r, i) => [i, r] as const).reverse().map(([i, r]) => X(i).toFixed(1) + ',' + Y(r.v).toFixed(1)).join(' '))
const xt = computed(() => { const n = years.value, st = n <= 6 ? 1 : n <= 15 ? 3 : n <= 30 ? 5 : 10; const o: number[] = []; for (let y = 0; y <= n; y += st) o.push(y); if (o[o.length - 1] !== n) o.push(n); return o.filter((y, i) => i === o.length - 1 || n - y >= st / 2) })
const ask = () => window.dispatchEvent(new CustomEvent('aidi-ai', { detail: 'I am planning for ' + goalName.value + ': ' + (hasGoal.value ? usd(p.target) + ' by ' + p.year : 'by ' + p.year) + ', putting in ' + usd(Number(p.monthly) || 0) + ' a month with a ' + MIX[p.mix].l + ' mix. Explain what this means for me and how it fits my plan.' }))
</script>
<template>
  <div class="gc">
    <div class="card q">
      <div class="stp"><i class="on" /><i :class="{ on: p.target > 0 || p.goal === 'grow' }" /><i :class="{ on: p.monthly > 0 || p.start > 0 }" /></div>
      <h3>Plan a goal</h3><p class="mut sm">Three questions. Change any answer and the picture updates.</p>
      <p class="ql">1. What are you saving for?</p>
      <div class="chips"><button v-for="g in GOALS" :key="g[0]" type="button" :class="{ on: p.goal === g[0] }" @click="pick(g[0])">{{ g[1] }}</button></div>
      <p class="ql">2. {{ p.goal === 'grow' ? 'Until which year?' : 'How much, and by which year?' }}</p>
      <div class="two" :class="{ one: p.goal === 'grow' }">
        <label v-if="p.goal !== 'grow'" class="inp"><span>$</span><input v-model.number="p.target" type="number" min="0" step="1000" aria-label="Goal amount"><em>USD</em></label>
        <label class="inp"><input v-model.number="p.year" type="number" :min="now + 1" :max="now + 50" aria-label="Year"></label>
      </div>
      <p class="ql">3. What can {{ you }} put in?</p>
      <label class="inp"><span>$</span><input v-model.number="p.monthly" type="number" min="0" step="50" aria-label="Each month"><em>a month</em></label>
      <label class="inp st"><span>$</span><input v-model.number="p.start" type="number" min="0" step="1000" aria-label="Starting amount"><em>to start with</em></label>
      <p v-if="start" class="hint">{{ mine === false ? 'They have' : 'You have' }} {{ usd(start) }} in investments and cash today, not counting private stakes or property. <button v-if="Math.round(start) !== p.start" type="button" @click="p.start = Math.round(start)">Use this</button></p>
      <p class="ql">How {{ you }} invest</p>
      <div class="chips"><button v-for="k in MIXES" :key="k" type="button" :class="{ on: p.mix === k }" @click="p.mix = k">{{ MIX[k].l }}</button></div>
      <p class="hint">{{ MIX[p.mix].d }}{{ risk ? ' Set from ' + (mine === false ? 'their' : 'your') + ' risk level.' : '' }}</p>
      <button type="button" class="adv" @click="p.adv = !p.adv">{{ p.adv ? 'Hide' : 'Show' }} the numbers behind this (return, fees) {{ p.adv ? '▴' : '▾' }}</button>
      <div v-if="p.adv" class="two ad">
        <label class="inp"><input v-model.number="p.rate" type="number" min="0" max="20" step="0.5" aria-label="Yearly return"><em>% return a year</em></label>
        <label class="inp"><input v-model.number="p.fee" type="number" min="0" max="5" step="0.05" aria-label="Yearly fees"><em>% fees</em></label>
      </div>
    </div>
    <div class="card a">
      <div class="vd">
        <span class="ic" :class="state"><svg v-if="state === 'safe' || state === 'ok'" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" /></svg><svg v-else-if="state === 'short'" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v6M12 17h.01" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" /></svg><svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17l6-6 4 4 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
        <div>
          <b v-if="state === 'safe'">On track for {{ goalName }} by {{ p.year }}, even in bad markets</b>
          <b v-else-if="state === 'ok'">On track for {{ goalName }} by {{ p.year }}</b>
          <b v-else-if="state === 'short'">Short of the goal for {{ goalName }} by {{ p.year }}</b>
          <b v-else>Where {{ goalName }} could be by {{ p.year }}</b>
          <span>In a typical market {{ you }}'d have about <strong>{{ usd(end(mid).v) }}</strong><template v-if="hasGoal">, {{ end(mid).v >= p.target ? 'above' : 'below' }} the goal of {{ usd(p.target) }}</template>.</span>
        </div>
      </div>
      <div class="three">
        <div><span>Bad markets</span><b>{{ short(end(lo).v) }}</b><em>1 in 10 chance of less</em></div>
        <div><span>Typical</span><b class="tp">{{ short(end(mid).v) }}</b><em>Most likely</em></div>
        <div><span>Good markets</span><b>{{ short(end(hi).v) }}</b><em>1 in 10 chance of more</em></div>
      </div>
      <svg :viewBox="'0 0 ' + W + ' ' + H" class="ch" role="img" :aria-label="'Typical ' + usd(end(mid).v) + ' by ' + p.year">
        <template v-for="g in grid" :key="g"><line :x1="L" :x2="W - R" :y1="Y(g)" :y2="Y(g)" class="gl" /><text :x="L" :y="Y(g) - 4" class="yt">{{ tick(g) }}</text></template>
        <polygon :points="band" class="bd" />
        <polyline :points="pts(mid, 'paid')" class="pd" />
        <polyline :points="pts(mid)" class="md" />
        <line v-if="hasGoal" :x1="L" :x2="W - R" :y1="Y(p.target)" :y2="Y(p.target)" class="gol" />
        <text v-for="l in labels" :key="l.k" :x="W - R - 2" :y="l.y" text-anchor="end" :class="l.c" paint-order="stroke" stroke="#fff" stroke-width="3">{{ l.t }}</text>
        <text v-for="y in xt" :key="y" :x="X(y)" :y="H - 6" :text-anchor="y === 0 ? 'start' : y === years ? 'end' : 'middle'" class="xt">{{ y === 0 ? 'Today' : now + y }}</text>
      </svg>
      <div v-if="state === 'short' || state === 'ok'" class="fx">
        <b>{{ state === 'short' ? 'To reach it, even in bad markets' : 'To stay on track even in bad markets' }}</b>
        <ul><li>Put in <strong>{{ usd(needMonthly) }} a month</strong> instead of {{ usd(Number(p.monthly) || 0) }}<template v-if="needYear">, or</template></li><li v-if="needYear">Aim for <strong>{{ needYear }}</strong> instead of {{ p.year }}.</li></ul>
      </div>
      <div v-if="mine" class="bt"><NuxtLink to="/w?t=plan" class="btn secondary sm">Go to my financial plan</NuxtLink><button v-if="ai" type="button" class="btn secondary sm" @click="ask">Ask Aidi about this</button></div>
      <p class="mut sm nt">An illustration with typical returns for a {{ MIX[p.mix].l }} mix after fees ({{ p.fee }}% a year), before tax and inflation. Real markets go up and down; this isn't a forecast or advice.</p>
    </div>
  </div>
</template>
<style scoped>
.gc { display: grid; grid-template-columns: 360px minmax(0, 1fr); gap: 16px; align-items: start; }
.card h3 { margin: 0; font-size: 15px; } .sm { font-size: 12.5px; } .q > p.sm { margin: 4px 0 0; }
.stp { display: flex; gap: 6px; margin-bottom: 10px; } .stp i { flex: 1; height: 3px; background: var(--c-rule-strong); } .stp i.on { background: var(--c-blue-deep); }
.ql { margin: 16px 0 8px; font-size: 14px; font-weight: 600; }
.chips { display: flex; gap: 8px; flex-wrap: wrap; } .chips button { background: #fff; border: 1px solid var(--c-rule-strong); padding: 8px 12px; font: inherit; font-size: 13px; cursor: pointer; color: var(--c-ink); }
.chips button.on { background: #eef4fa; border-color: #9dbfdc; color: var(--c-blue-deep); font-weight: 600; }
.two { display: grid; grid-template-columns: minmax(0, 1fr) 92px; gap: 8px; } .two > * { min-width: 0; } .two.one { grid-template-columns: 1fr; } .two.ad { grid-template-columns: 1fr 1fr; margin-top: 8px; }
.inp { display: flex; align-items: center; gap: 6px; border: 1px solid var(--c-rule-strong); padding: 0 12px; background: #fff; } .inp.st { margin-top: 8px; }
.inp input { flex: 1; min-width: 0; border: 0; outline: 0; padding: 10px 0; font: inherit; font-size: 15px; background: none; } .inp span, .inp em { font-style: normal; font-size: 12.5px; color: var(--c-muted); white-space: nowrap; }
.hint { margin: 6px 0 0; font-size: 12.5px; color: var(--c-muted); } .hint button { background: none; border: 0; padding: 0; color: var(--c-blue-deep); font: inherit; cursor: pointer; }
.adv { background: none; border: 0; padding: 0; margin-top: 16px; color: var(--c-blue-deep); font: inherit; font-size: 12.5px; cursor: pointer; }
.vd { display: flex; gap: 14px; align-items: center; padding-bottom: 16px; margin-bottom: 16px; border-bottom: 1px solid var(--c-rule); }
.vd b { display: block; font-size: 17px; } .vd span { font-size: 13px; color: var(--c-ink-soft); } .vd strong { font-weight: 600; }
.ic { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; flex: none; color: #fff; background: var(--c-blue-deep); } .ic svg { width: 18px; height: 18px; }
.ic.safe, .ic.ok { background: #2e7d4f; } .ic.short { background: #b7791f; }
.three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 10px; }
.three div { border: 1px solid var(--c-rule); padding: 12px 14px; } .three span, .three em { display: block; font-size: 12px; color: var(--c-muted); font-style: normal; } .three b { display: block; font-size: 20px; font-weight: 600; margin: 2px 0; } .three b.tp { color: var(--c-blue-deep); }
.ch { width: 100%; height: auto; display: block; }
.gl { stroke: rgba(15,17,21,.07); } .bd { fill: rgba(38,117,176,.12); } .md { fill: none; stroke: #1c547d; stroke-width: 2.5; } .pd { fill: none; stroke: #9aa1a9; stroke-width: 1.5; stroke-dasharray: 4 4; }
.gol { stroke: #2e7d4f; stroke-dasharray: 6 4; } .gt { font-size: 11px; fill: #2e7d4f; } .mt { font-size: 11px; fill: #1c547d; font-weight: 600; } .pt { font-size: 11px; fill: #6e737b; } .xt { font-size: 11px; fill: #6e737b; } .yt { font-size: 10.5px; fill: #9aa1a9; }
.fx { border-top: 1px solid var(--c-rule); padding-top: 14px; margin-top: 10px; font-size: 13px; } .fx b { font-size: 14px; } .fx ul { margin: 6px 0 0; padding-left: 18px; } .fx li { margin: 4px 0; }
.bt { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; } .nt { margin: 12px 0 0; }
@media (max-width: 900px) { .gc { grid-template-columns: 1fr; } .three b { font-size: 17px; } }
</style>
