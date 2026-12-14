<script setup lang="ts">
// Aidi Business → Banking & Treasury → Treasury (Nigerian companies, Aidi Technology Limited): idle cash in fixed-rate plans.
interface Plan { id: string; name: string; currency: string; rate: number | null; principal: number; term_months: number; started_on: string; matures_on: string; status: string; earned: number | null; at_maturity: number | null; progress: number; paid_out: string | null }
const props = defineProps<{ canMove?: boolean }>()
const { data, refresh } = await useFetch<Record<string, any>>('/api/money', { key: 'inv-/api/money' })
const t = computed(() => data.value?.treasury as { on: boolean; show_rates?: boolean; rates: { months: number; rate: number | null }[]; min: number; early: string; currency: string; plans: Plan[] } | undefined)
const months = ref(6), amount = ref<number | null>(null), source = ref('')
const busy = ref(''), msg = ref(''), ok = ref('')
watchEffect(() => { const r = t.value?.rates ?? []; if (r.length && !r.some((x) => x.months === months.value)) months.value = r[Math.min(1, r.length - 1)]!.months })
const sources = computed(() => { const by = (data.value?.totals?.by ?? {}) as Record<string, number>; return (t.value?.currency === 'NGN' ? ['NGN'] : ['USDC', 'USDT', 'USD']).map((k) => ({ k, v: Math.max(0, by[k] ?? 0) })).filter((x) => x.v > 0 || x.k === 'USDC') })
watchEffect(() => { if (!sources.value.some((x) => x.k === source.value)) source.value = (sources.value.find((x) => x.v > 0) ?? sources.value[0])?.k ?? '' })
const rate = computed(() => t.value?.rates.find((x) => x.months === months.value)?.rate ?? 0)
const earn = computed(() => Math.round((Number(amount.value) || 0) * (rate.value / 100) * (months.value / 12) * 100) / 100)
const back = computed(() => { const d = new Date(); d.setMonth(d.getMonth() + months.value); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) })
const active = computed(() => (t.value?.plans ?? []).filter((p) => p.status === 'active'))
const past = computed(() => (t.value?.plans ?? []).filter((p) => p.status !== 'active'))
const earnedTotal = computed(() => active.value.filter((p) => p.currency !== 'NGN').reduce((s, p) => s + (p.earned ?? 0), 0))
const shows = computed(() => t.value?.show_rates !== false)
const cur = (v: number, c: string) => (c === 'NGN' ? '₦' + Math.round(v).toLocaleString('en-NG') : '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const day = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.'
async function start() {
  if (!await askConfirm(shows.value ? 'Put ' + cur(Number(amount.value), t.value!.currency) + ' in a ' + months.value + '-month plan at ' + rate.value + '%? It comes back with ' + cur(Number(amount.value) + earn.value, t.value!.currency) + ' on ' + back.value + '.' : 'Put ' + cur(Number(amount.value), t.value!.currency) + ' in a ' + months.value + '-month plan? It comes back with interest on ' + back.value + '.')) return
  busy.value = 'start'; msg.value = ''; ok.value = ''
  try { await $fetch('/api/money', { method: 'POST', body: { action: 'treasury_start', months: months.value, amount: Number(amount.value), source: source.value } }); ok.value = 'Plan started.'; amount.value = null; await refresh() } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
async function end(p: Plan) {
  if (!await askConfirm('End this plan early? ' + (t.value?.early === 'none' ? 'No interest is paid when a plan ends early; ' + cur(p.principal, p.currency) + ' goes back to your balance.' : (p.earned != null ? cur(p.principal + p.earned, p.currency) : cur(p.principal, p.currency) + ' and interest so far') + ' goes back to your balance.'))) return
  busy.value = p.id; msg.value = ''
  try { await $fetch('/api/money', { method: 'POST', body: { action: 'treasury_end', plan_id: p.id } }); ok.value = 'Plan ended. The money is back in your balance.'; await refresh() } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
</script>
<template>
  <div class="tr2">
    <p v-if="msg" class="error">{{ msg }}</p><p v-if="ok" class="okm">{{ ok }}</p>
    <EmptyState v-if="!data?.live" icon="bank" title="Treasury comes with your money account" text="Open your money account on the Money tab, then put idle cash in a fixed-rate plan." card />
    <EmptyState v-else-if="!t?.on" icon="bank" title="Treasury is coming soon" text="Fixed-rate plans on idle cash, managed by Aidi." card />
    <div v-else class="g">
      <section class="card">
        <div class="hd"><div><h3>Your treasury</h3><p class="sub">Idle cash earning a fixed rate, managed by Aidi.</p></div><span v-if="shows && earnedTotal" class="pill">{{ cur(earnedTotal, 'USD') }} earned so far</span></div>
        <div v-for="p in active" :key="p.id" class="pl">
          <span class="cu" :class="{ ng: p.currency === 'NGN' }">{{ p.currency === 'NGN' ? '₦' : '$' }}</span>
          <div class="px"><b>{{ p.term_months }}-month {{ p.currency === 'NGN' ? 'naira' : 'USD' }}<template v-if="p.rate != null"> · {{ p.rate }}%</template></b><small>{{ cur(p.principal, p.currency) }} · {{ day(p.started_on) }} → {{ day(p.matures_on) }}</small><span class="bar"><i :style="{ width: Math.round(p.progress * 100) + '%' }" /></span></div>
          <div class="pr"><b>{{ cur(p.principal + (p.earned ?? 0), p.currency) }}</b><small v-if="p.earned != null">+{{ cur(p.earned, p.currency) }} so far</small><small v-else>Earning a fixed rate</small><button v-if="canMove" class="lk" type="button" :disabled="!!busy" @click="end(p)">End early</button></div>
        </div>
        <p v-if="!active.length" class="sub none">No plans yet. Start one on the right.</p>
        <details v-if="past.length" class="past"><summary>Ended plans ({{ past.length }})</summary>
          <div v-for="p in past" :key="p.id" class="pp"><span>{{ p.term_months }}-month{{ p.rate != null ? ' · ' + p.rate + '%' : '' }} · {{ cur(p.principal, p.currency) }}</span><span>{{ p.status === 'matured' ? 'Matured' : 'Ended early' }} · {{ cur(Number(p.paid_out ?? 0), p.currency) }} back</span></div></details>
      </section>
      <section class="card">
        <h3>Start a fixed plan</h3>
        <div class="terms"><button v-for="r in t.rates" :key="r.months" type="button" :class="{ on: months === r.months }" @click="months = r.months"><span>{{ r.months }} months</span><b>{{ r.rate != null ? r.rate + '%' : 'Fixed' }}</b></button></div>
        <label class="amt"><em>{{ t.currency === 'NGN' ? '₦' : '$' }}</em><input v-model.number="amount" type="number" :min="t.min || 1" step="100" placeholder="0" aria-label="Amount"></label>
        <div v-if="t.currency !== 'NGN'" class="src"><span>From</span><select v-model="source" aria-label="Pay from"><option v-for="x in sources" :key="x.k" :value="x.k">{{ x.k }} · {{ cur(x.v, 'USD') }} available</option></select></div>
        <p v-else class="sub">From your naira balance · {{ cur(sources[0]?.v ?? 0, 'NGN') }} available</p>
        <dl><template v-if="shows"><dt>You earn</dt><dd>{{ cur(earn, t.currency) }}</dd></template><dt>Back to you on</dt><dd>{{ back }}</dd><dt>Ending early</dt><dd>{{ t.early === 'none' ? 'No interest' : 'Interest so far' }}</dd><dt v-if="t.min">Minimum</dt><dd v-if="t.min">{{ cur(t.min, t.currency) }}</dd></dl>
        <button class="btn wide" type="button" :disabled="!canMove || !!busy || !Number(amount) || Number(amount) < (t.min || 0)" @click="start">{{ busy === 'start' ? 'Starting…' : 'Start ' + months + '-month plan' }}</button>
        <p class="sub">{{ shows ? 'Rates are set by Aidi and fixed for the term.' : 'Your rate is set by Aidi, fixed for the term and shown on your plan confirmation.' }} Your money comes back to your balance automatically at the end.</p>
      </section>
    </div>
  </div>
</template>
<style scoped>
.tr2 { display: flex; flex-direction: column; gap: 14px; }
.g { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 16px; align-items: start; }
.card h3 { margin: 0; font-size: 16px; } .sub { font-size: 12.5px; color: var(--c-muted); margin: 4px 0 0; } .none { padding: 14px 0; }
.hd { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 6px; }
.pill { font-size: 12.5px; font-weight: 600; color: #2e7d4f; white-space: nowrap; padding-top: 2px; }
.pl { display: flex; align-items: center; gap: 14px; padding: 16px 0; border-top: 1px solid var(--c-rule); } .hd + .pl { margin-top: 8px; }
.cu { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 13px; flex: none; background: var(--c-blue-deep); } .cu.ng { background: #0c1a2e; }
.px { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; } .px b { font-size: 14px; } .px small { font-size: 12px; color: var(--c-muted); }
.bar { display: block; height: 5px; background: #eef1f4; width: 180px; max-width: 100%; margin-top: 6px; } .bar i { display: block; height: 100%; background: var(--c-blue-deep); }
.pr { text-align: right; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; } .pr b { font-size: 15px; font-variant-numeric: tabular-nums; } .pr small { font-size: 12px; color: var(--c-muted); }
.lk { background: none; border: 0; padding: 0; margin-top: 4px; color: var(--c-blue-deep); font: inherit; font-size: 12px; cursor: pointer; }
.past { margin-top: 10px; border-top: 1px solid var(--c-rule); padding-top: 10px; font-size: 12.5px; } .past summary { cursor: pointer; color: var(--c-ink-soft); } .pp { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; color: var(--c-muted); }
.terms { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 14px 0 10px; }
.terms button { border: 1px solid var(--c-rule-strong); background: #fff; padding: 10px 12px; text-align: left; font: inherit; cursor: pointer; } .terms button.on { border-color: #9dbfdc; background: #f3f8fc; }
.terms span { display: block; font-size: 12px; color: var(--c-muted); } .terms b { font-size: 18px; font-weight: 600; }
.amt { display: flex; align-items: baseline; gap: 6px; border: 1px solid var(--c-rule-strong); padding: 10px 12px; } .amt em { font-style: normal; font-size: 20px; font-weight: 600; } .amt input { border: 0; outline: 0; font: inherit; font-size: 20px; font-weight: 600; width: 100%; min-width: 0; padding: 0; background: none; }
.src { display: flex; align-items: center; gap: 10px; margin-top: 8px; font-size: 12.5px; color: var(--c-muted); } .src select { flex: 1; border: 1px solid var(--c-rule-strong); padding: 7px 8px; font: inherit; font-size: 13px; background: #fff; }
dl { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px 12px; margin: 14px 0; font-size: 13px; } dt { color: var(--c-muted); } dd { margin: 0; font-weight: 600; text-align: right; }
.wide { width: 100%; }
@media (max-width: 860px) { .g { grid-template-columns: 1fr; } }
</style>
