<script setup lang="ts">
// Add to trading from a balance held with Aidi: pick where from (USDT, USDC, dollar or naira wallet), the amount, and
// see what the trading account gets (priced live; naira at a locked price), then move it.
const props = defineProps<{ api: string; trade: { on: boolean; open?: boolean; fee?: number; auto?: number; balances?: Record<string, number> }; only?: string; preview?: boolean; title?: boolean }>()
const emit = defineEmits<{ (e: 'done'): void }>()
const META: Record<string, { name: string; sym: string; bg: string }> = { USDT: { name: 'USDT', sym: '₮', bg: '#26a17b' }, USDC: { name: 'USDC', sym: '$', bg: '#2775ca' }, USD: { name: 'Dollar wallet', sym: '$', bg: '#1c547d' }, NGN: { name: 'Naira', sym: '₦', bg: '#0c1a2e' } }
const sources = computed(() => Object.entries(props.trade.balances ?? {}).filter(([k]) => !props.only || k === props.only).map(([k, v]) => ({ k, v })))
const src = ref('')
watchEffect(() => { if (!sources.value.some((x) => x.k === src.value)) src.value = (sources.value.find((x) => x.v > 0) ?? sources.value[0])?.k ?? props.only ?? '' })
const avail = computed(() => sources.value.find((x) => x.k === src.value)?.v ?? 0)
const amount = ref<number | null>(null)
const q = ref<{ token: string; pay: number; usd: number; fee: number; rate: number; expires_at: string } | null>(null)
const busy = ref(''), msg = ref(''), ok = ref(''), qmsg = ref('')
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.'
async function quote() {
  q.value = null; qmsg.value = ''
  if (!(Number(amount.value) > 0) || props.preview) return null
  try { const r = await $fetch<{ quote: NonNullable<typeof q.value> }>(props.api, { method: 'POST', body: { action: 'alpaca_fund_quote', source: src.value, amount: Number(amount.value) } }); q.value = r.quote; return r.quote } catch (e) { qmsg.value = err(e); return null }
}
let t: ReturnType<typeof setTimeout> | null = null
watch([src, amount], () => { q.value = null; qmsg.value = ''; if (t) clearTimeout(t); if (Number(amount.value) > 0) t = setTimeout(quote, 450) })
async function move() {
  if (props.preview) { msg.value = 'Preview only.'; return }
  busy.value = 'c'; msg.value = ''; ok.value = ''
  try {
    const qq = q.value && Date.parse(q.value.expires_at) > Date.now() + 3000 ? q.value : await quote()
    if (!qq) { msg.value = qmsg.value || 'Could not get a price. Try again.'; return }
    const r = await $fetch<{ state: string; usd: number }>(props.api, { method: 'POST', body: { action: 'alpaca_fund', token: qq.token } })
    ok.value = r.state === 'sent' ? usd(r.usd) + ' is on its way to your trading account. It is usually there within minutes.' : 'Thanks. ' + usd(r.usd) + ' moves to your trading account once our team approves it, usually the same working day.'
    q.value = null; amount.value = null; emit('done')
  } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
const usd = (v: number) => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmt = (v: number, c: string) => (c === 'NGN' ? '₦' + Math.round(v).toLocaleString('en-NG') : c === 'USD' ? usd(v) : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + c)
const unit = computed(() => (src.value === 'NGN' ? 'NGN' : src.value === 'USD' ? 'USD' : src.value))
</script>
<template>
  <div class="tf">
    <div v-if="title !== false" class="hd"><h3>Add to trading from your balance</h3><p class="sub">Move money you already have with us into your trading account. No bank transfer needed.</p></div>
    <template v-if="!only">
      <p class="lbl">From</p>
      <div class="srcs"><label v-for="x in sources" :key="x.k" class="sc" :class="{ on: src === x.k, off: !x.v }"><input v-model="src" type="radio" :value="x.k" class="sr" :disabled="!x.v">
        <span class="ic" :style="{ background: META[x.k]?.bg }">{{ META[x.k]?.sym }}</span><span class="tx"><b>{{ META[x.k]?.name }}</b><em>{{ fmt(x.v, x.k) }} available</em></span><span class="rad" /></label></div>
    </template>
    <div class="ft">
      <div class="box"><small>You move</small><label class="big"><em v-if="unit === 'NGN'" class="cu">₦</em><em v-else-if="unit === 'USD'" class="cu">$</em><input v-model.number="amount" type="number" min="1" step="any" placeholder="0.00" aria-label="Amount to move"><em v-if="unit !== 'NGN' && unit !== 'USD'" class="cu2">{{ unit }}</em></label>
        <div class="quick"><button v-for="p in [0.25, 0.5]" :key="p" type="button" :disabled="!avail" @click="amount = Math.floor(avail * p * 100) / 100">{{ p * 100 }}%</button><button type="button" :disabled="!avail" @click="amount = Math.floor(avail * 100) / 100">All</button></div></div>
      <span class="arr" aria-hidden="true">→</span>
      <div class="box"><small>Trading account gets</small><b class="bigv">{{ q ? usd(q.usd) : '—' }}<em>USD</em></b><p class="sub">Ready to buy stocks, ETFs or crypto</p></div>
    </div>
    <p v-if="qmsg" class="error">{{ qmsg }}</p>
    <div class="sum"><div><span>Rate</span><b>{{ src === 'NGN' ? (q ? '₦' + Math.round(q.rate).toLocaleString('en-NG') + ' per $1' : 'Locked when you move') : '1 ' + unit + ' = $1.00' }}</b></div><div><span>Fee</span><b>{{ q ? (q.fee ? usd(q.fee) : 'None') : trade.fee ? trade.fee + '%' : 'None' }}</b></div><div><span>Arrives</span><b>Within minutes</b></div></div>
    <div class="ac"><p>{{ trade.auto ? 'Amounts over ' + usd(trade.auto) + ' are checked by our team first.' : 'Our team checks each one first, usually the same working day.' }}{{ src === 'NGN' ? ' Naira is changed to USDT, then paid in as dollars.' : '' }}</p>
      <button class="btn lg" type="button" :disabled="!!busy || !Number(amount) || !!qmsg" @click="move">{{ busy ? 'Moving…' : q ? 'Move ' + usd(q.usd) + ' to trading' : 'Move to trading' }}</button></div>
    <p v-if="ok" class="okm">{{ ok }}</p><p v-if="msg" class="error">{{ msg }}</p>
  </div>
</template>
<style scoped>
.tf { display: flex; flex-direction: column; gap: 14px; }
.hd h3 { margin: 0; font-size: 16px; } .sub { font-size: 12.5px; color: var(--c-muted); margin: 3px 0 0; }
.lbl { margin: 0 0 -6px; font-size: 12.5px; font-weight: 600; }
.srcs { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.sc { display: flex; align-items: center; gap: 10px; border: 1px solid var(--c-rule-strong); padding: 12px 14px; background: #fff; cursor: pointer; } .sc.on { border-color: #9dbfdc; background: #f3f8fc; } .sc.off { opacity: .55; cursor: default; }
.sr { position: absolute; opacity: 0; pointer-events: none; }
.ic { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 13px; flex: none; }
.tx { flex: 1; min-width: 0; display: flex; flex-direction: column; } .tx b { font-size: 13.5px; } .tx em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.rad { width: 16px; height: 16px; border-radius: 50%; border: 1.5px solid var(--c-rule-strong); flex: none; } .sc.on .rad { border: 5px solid var(--c-blue-deep); }
.ft { display: grid; grid-template-columns: minmax(0, 1fr) 36px minmax(0, 1fr); align-items: center; gap: 10px; }
.box { border: 1px solid var(--c-rule-strong); padding: 14px 16px; background: #fff; min-width: 0; } .box small { display: block; font-size: 11.5px; color: var(--c-muted); text-transform: uppercase; letter-spacing: .04em; margin-bottom: 6px; }
.big { display: flex; align-items: baseline; gap: 4px; } .big input { border: 0; outline: 0; font: inherit; font-size: 26px; font-weight: 600; width: 100%; min-width: 0; padding: 0; background: none; font-variant-numeric: tabular-nums; }
.cu { font-style: normal; font-size: 26px; font-weight: 600; } .cu2 { font-style: normal; font-size: 15px; color: var(--c-muted); }
.bigv { font-size: 26px; font-weight: 600; letter-spacing: -.01em; font-variant-numeric: tabular-nums; } .bigv em { font-style: normal; font-size: 15px; color: var(--c-muted); font-weight: 500; margin-left: 6px; }
.arr { width: 36px; height: 36px; border-radius: 50%; border: 1px solid var(--c-rule-strong); display: grid; place-items: center; color: var(--c-muted); background: #fff; }
.quick { display: flex; gap: 6px; margin-top: 10px; } .quick button { font: inherit; font-size: 12px; border: 1px solid var(--c-rule-strong); padding: 4px 9px; background: #fff; color: var(--c-ink-soft); cursor: pointer; } .quick button:disabled { opacity: .5; cursor: default; }
.sum { border-top: 1px solid var(--c-rule); padding-top: 12px; display: grid; gap: 7px; font-size: 13px; } .sum div { display: flex; justify-content: space-between; gap: 12px; } .sum span { color: var(--c-muted); } .sum b { font-weight: 600; }
.ac { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; } .ac p { margin: 0; font-size: 12px; color: var(--c-muted); max-width: 440px; }
.btn.lg { padding: 11px 18px; font-size: 14px; }
@media (max-width: 700px) { .ft { grid-template-columns: 1fr; } .arr { margin: 0 auto; transform: rotate(90deg); } }
</style>
