<script setup lang="ts">
// Money → Send: who, how much, when (today, a later date, or repeating), the memo they see, then a review. Payments
// over the company's limit go to another admin for approval first.
// Aidi Business uses /api/money; an Aidi client's own Money pages use /api/w/money (AidiMoney provides it).
const mapi = inject<string>('moneyApi', '/api/money')
interface Payee { id: string; name: string; method: string; initials: string; detail: string; usable_from: string | null }
const props = defineProps<{ payee: string | null; balance: number; approveOver: number; approvers: number; feePct: number; country: 'US' | 'NG' }>()
const emit = defineEmits<{ done: []; cancel: []; addPayee: [] }>()
const { data } = await useFetch<{ payees: Payee[]; usdt: boolean }>(mapi + '/payees', { key: 'biz-payees' + mapi })
const ready = computed(() => (data.value?.payees ?? []).filter((p) => !p.usable_from))
const f = reactive({ payee_id: props.payee ?? '', amount: '' as string | number, send_on: '', repeat: 'none', memo: '', asset: 'USDC' })
watch(ready, (r) => { if (!f.payee_id && r.length === 1) f.payee_id = r[0]!.id }, { immediate: true })
const p = computed(() => ready.value.find((x) => x.id === f.payee_id) ?? null)
const choose = ref(!props.payee)
const amt = computed(() => Math.round(Number(f.amount || 0) * 100) / 100)
const today = new Date().toISOString().slice(0, 10)
const METHOD: Record<string, [string, string]> = { ach: ['ACH', '1–3 business days'], wire: ['Wire', 'Same business day'], usdc: ['USDC', 'Within minutes'], usdt: ['USDT', 'Within minutes'], ngn: ['Nigerian bank', 'Same day, after conversion'] }
const fee = computed(() => (props.country === 'US' && p.value && ['ach', 'wire'].includes(p.value.method) ? Math.round(amt.value * props.feePct) / 100 : 0))
const over = computed(() => props.approveOver > 0 && amt.value > props.approveOver)
const est = ref<number | null>(null)
watch(() => [amt.value, f.asset, p.value?.method], async () => {
  est.value = null
  if (p.value?.method !== 'ngn' || !(amt.value > 0)) return
  try { const r = await $fetch<{ get: number }>(mapi, { method: 'POST', body: { action: 'stable_ng_estimate', asset: f.asset, dir: 'out', amount: amt.value } }); est.value = r.get } catch { est.value = null }
})
const busy = ref(false), msg = ref('')
async function submit() {
  busy.value = true; msg.value = ''
  try {
    const r = await $fetch<{ status: string; error?: string }>(mapi, { method: 'POST', body: { action: 'pay', ...f, amount: amt.value, send_on: f.send_on || today } })
    if (r.status === 'failed') { msg.value = r.error ?? 'It could not be sent.'; return }
    emit('done')
  } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not send it.' } finally { busy.value = false }
}
const money = (v: number) => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const REPEAT: Record<string, string> = { none: 'Does not repeat', weekly: 'Every week', biweekly: 'Every 2 weeks', monthly: 'Every month' }
const arrives = computed(() => { if (!p.value) return ''; const d = new Date((f.send_on || today) + 'T12:00:00Z'); const add = p.value.method === 'ach' ? 3 : p.value.method === 'wire' ? 0 : 0; d.setUTCDate(d.getUTCDate() + add); return (add ? 'By ' : '') + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + (add ? ', estimated' : '') })
</script>

<template>
  <div class="ms">
    <form class="card w1" @submit.prevent="submit">
      <span class="cap">Send money</span>
      <div v-if="!ready.length" class="none"><p class="mut">Add a payee first. New payees can be paid after a short wait.</p><button type="button" class="btn" @click="emit('addPayee')">＋ New payee</button></div>
      <template v-else>
        <div v-if="p && !choose" class="who"><span class="av">{{ p.initials }}</span><span><b>{{ p.name }}</b><em>{{ p.detail }}</em></span><button type="button" class="lk" @click="choose = true">Change</button></div>
        <div v-else class="pick"><button v-for="x in ready" :key="x.id" type="button" :class="{ on: f.payee_id === x.id }" @click="f.payee_id = x.id; choose = false"><span class="av">{{ x.initials }}</span><span><b>{{ x.name }}</b><em>{{ x.detail }}</em></span></button></div>
        <label class="amt"><span class="sr">Amount</span><em>$</em><input v-model="f.amount" type="number" min="0.01" step="0.01" placeholder="0.00" inputmode="decimal" required></label>
        <span class="xs mut">{{ money(balance) }} available<template v-if="p?.method === 'ngn' && est"> · they get about ₦{{ Math.round(est).toLocaleString('en-NG') }}</template><template v-if="country === 'NG' && (p?.method === 'ach' || p?.method === 'wire')"> · paid in dollars from your USDC (1 USDC = $1)</template></span>
        <div v-if="p" class="mth"><div class="on"><b>{{ METHOD[p.method]?.[0] }}</b><span>{{ METHOD[p.method]?.[1] }}</span></div>
          <div v-if="p.method === 'ngn'" class="seg"><span class="xs mut">Pay from</span><button type="button" :class="{ on: f.asset === 'USDC' }" @click="f.asset = 'USDC'">USDC</button><button v-if="data?.usdt" type="button" :class="{ on: f.asset === 'USDT' }" @click="f.asset = 'USDT'">USDT</button></div></div>
        <div class="two"><label>When<input v-model="f.send_on" type="date" :min="today"></label>
          <label>Repeat<select v-model="f.repeat"><option v-for="(l, k) in REPEAT" :key="k" :value="k">{{ l }}</option></select></label></div>
        <label>Memo they see<input v-model="f.memo" maxlength="140" placeholder="Invoice 1042"></label>
      </template>
    </form>
    <aside v-if="ready.length" class="card rv">
      <span class="cap">Review</span>
      <div class="tot">{{ money(amt) }}</div><span class="xs mut">{{ p ? 'to ' + p.name + ' by ' + METHOD[p.method]?.[0] : 'Choose who to pay' }}</span>
      <div class="rows">
        <div><span>Goes out</span><span>{{ !f.send_on || f.send_on === today ? 'Today' : new Date(f.send_on + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) }}</span></div>
        <div><span>Arrives</span><span>{{ arrives || '—' }}</span></div>
        <div><span>Fee</span><span>{{ money(fee) }}</span></div>
        <div v-if="f.repeat !== 'none'"><span>Repeats</span><span>{{ REPEAT[f.repeat] }}</span></div>
        <div class="t"><span>Total</span><span>{{ money(amt + fee) }}</span></div>
      </div>
      <p v-if="over" class="note">ⓘ Over {{ money(approveOver) }}, so another admin approves it before it goes.<template v-if="!approvers"> No one else can approve yet: <NuxtLink to="/team">invite an admin</NuxtLink>.</template></p>
      <p v-if="amt + fee > balance" class="note warn">That's more than the available balance.</p>
      <p v-if="msg" class="error">{{ msg }}</p>
      <button type="button" class="btn full" :disabled="busy || !p || !(amt > 0) || amt + fee > balance || (over && !approvers)" @click="submit">{{ busy ? 'Sending…' : over ? 'Send for approval' : f.send_on && f.send_on > today ? 'Schedule payment' : 'Send ' + money(amt) }}</button>
      <button type="button" class="lk c" @click="emit('cancel')">Cancel</button>
    </aside>
  </div>
</template>

<style scoped>
.ms { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 16px; align-items: start; }
.cap { font-size: 11px; text-transform: uppercase; letter-spacing: .07em; color: var(--c-muted); } .xs { font-size: 11.5px; } .mut { color: var(--c-muted); }
.w1 { padding: 24px 28px; display: flex; flex-direction: column; gap: 14px; }
.none { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.who, .pick button { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--c-rule); background: #fff; } .who > span:nth-child(2), .pick button > span:last-child { flex: 1; display: flex; flex-direction: column; min-width: 0; text-align: left; } .who b, .pick b { font-weight: 500; } .who em, .pick em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.pick { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } .pick button { font: inherit; cursor: pointer; } .pick button.on { border-color: #9dbfdc; background: #f3f8fc; }
.av { width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 600; color: var(--c-navy); background: #f1f1ee; flex: none; }
.lk { background: none; border: 0; padding: 0; font: inherit; font-size: 12.5px; color: var(--c-blue-deep); cursor: pointer; }
.amt { display: flex; flex-direction: row; align-items: baseline; gap: 4px; border-bottom: 1px solid var(--c-rule-strong); padding: 8px 0 6px; } .amt em { font-style: normal; font-family: var(--font-serif, Georgia, serif); font-size: 44px; color: var(--c-navy); }
.amt input { border: 0; outline: 0; font-family: var(--font-serif, Georgia, serif); font-size: 50px; color: var(--c-navy); width: 100%; padding: 0; background: none; } .sr { position: absolute; left: -9999px; }
.mth { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; } .mth > div.on { border: 1px solid #9dbfdc; background: #f3f8fc; padding: 10px 14px; display: flex; flex-direction: column; } .mth b { font-weight: 500; font-size: 13.5px; } .mth span { font-size: 12px; color: var(--c-muted); }
.seg { display: flex; gap: 6px; align-items: center; } .seg button { font: inherit; font-size: 12.5px; padding: 6px 11px; border: 1px solid var(--c-rule); background: #fff; cursor: pointer; } .seg button.on { border-color: #9dbfdc; background: #f3f8fc; color: var(--c-navy); }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
label { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--c-muted); }
input:not(.amt input), select { font: inherit; font-size: 13.5px; padding: 9px 11px; border: 1px solid var(--c-rule-strong); background: #fff; color: var(--c-ink); width: 100%; box-sizing: border-box; }
.rv { padding: 22px 24px; display: flex; flex-direction: column; gap: 4px; } .tot { font-family: var(--font-serif, Georgia, serif); font-size: 28px; color: var(--c-navy); margin-top: 10px; }
.rows { margin-top: 12px; } .rows > div { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #f1efea; font-size: 13px; } .rows > div span:first-child { color: var(--c-muted); } .rows .t { font-weight: 600; border: 0; } .rows .t span:first-child { color: var(--c-ink); }
.note { background: #fafaf8; border: 1px solid #efede8; padding: 10px 12px; font-size: 12.5px; color: var(--c-ink-soft); margin: 8px 0 0; } .note.warn { color: #8a5a00; }
.full { width: 100%; justify-content: center; margin-top: 12px; } .c { align-self: center; margin-top: 8px; } .error { margin: 6px 0 0; }
@media (max-width: 960px) { .ms, .two, .pick { grid-template-columns: 1fr; } }
</style>
