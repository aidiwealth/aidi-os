<script setup lang="ts">
// Nigeria, naira in and out through Busha (coins kept in BitGo).
// Add naira: You send ₦ → You get about USDT, then an account number for that one transfer with a tracker and timer.
// Cash out: You cash out USDT → Your bank gets about ₦, to a saved bank; staff approve it.
interface Bank { id: string; bank_name: string; account_last4: string; account_name: string }
interface Open { id: string; currency: string; amount: string; status: string; created_at: string; detail: { busha: { ngn: number; state: string; account: { bank: string; number: string; name: string }; expires_at: string | null } } }
const props = defineProps<{ api: string; coin: string; ng: { banks: Bank[]; open: Open | null }; balance: number; preview?: boolean }>()
const emit = defineEmits<{ (e: 'changed'): void }>()
const tab = ref<'in' | 'out'>('in')
const busy = ref(''), msg = ref(''), ok = ref('')
const amt = ref<number | null>(150000), outAmt = ref<number | null>(null), bankId = ref('')
const est = ref<{ pay: number; get: number; fee: number; rate: number } | null>(null), estOut = ref<typeof est.value>(null)
const hideOpen = ref(false)
const add = reactive({ open: false, code: '', bank: '', account: '', name: '' })
const list = ref<{ name: string; code: string }[]>([])
watchEffect(() => { if (!props.ng.banks.some((b) => b.id === bankId.value)) bankId.value = props.ng.banks[0]?.id ?? '' })
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.'
async function act(action: string, body: Record<string, unknown> = {}, quiet = false) {
  if (props.preview && !quiet) { msg.value = 'Preview only.'; return null }
  if (!quiet) { busy.value = action; msg.value = ''; ok.value = '' }
  try { return await $fetch<Record<string, any>>(props.api, { method: 'POST', body: { action, asset: props.coin, ...body } }) } catch (e) { if (!quiet) msg.value = err(e); return null } finally { if (!quiet) busy.value = '' }
}
// Live prices as the amount changes (nothing is created until the client confirms).
let ti: ReturnType<typeof setTimeout> | null = null, to: ReturnType<typeof setTimeout> | null = null
watch([amt, () => props.coin], () => { est.value = null; if (ti) clearTimeout(ti); if (Number(amt.value) >= 1000) ti = setTimeout(async () => { const r = await act('stable_ng_estimate', { dir: 'in', amount: Number(amt.value) }, true); est.value = r && Number(r.get) > 0 ? { pay: Number(r.pay), get: Number(r.get), fee: Number(r.fee) || 0, rate: Number(r.rate) || 0 } : null }, 450) }, { immediate: true })
watch([outAmt, () => props.coin], () => { estOut.value = null; if (to) clearTimeout(to); if (Number(outAmt.value) > 0) to = setTimeout(async () => { const r = await act('stable_ng_estimate', { dir: 'out', amount: Number(outAmt.value) }, true); estOut.value = r && Number(r.get) > 0 ? { pay: Number(r.pay), get: Number(r.get), fee: Number(r.fee) || 0, rate: Number(r.rate) || 0 } : null }, 450) })
async function start() { const r = await act('stable_ng_in', { amount: Number(amt.value) }); if (r) { hideOpen.value = false; emit('changed') } }
async function openAdd() { add.open = true; if (!list.value.length) { const r = await act('stable_ng_banks', {}, true); list.value = r?.banks ?? [] } }
let tr: ReturnType<typeof setTimeout> | null = null
watch(() => [add.bank, add.account], () => { add.name = ''; if (tr) clearTimeout(tr); if (add.bank && /^\d{10}$/.test(add.account)) tr = setTimeout(async () => { const r = await act('stable_ng_resolve', { bank_code: add.bank, account: add.account }, true); add.name = r?.account_name ?? '' }, 400) })
async function saveBank() { const r = await act('stable_ng_bank_add', { bank_code: add.bank, account: add.account, code: add.code }); if (r) { Object.assign(add, { open: false, code: '', bank: '', account: '', name: '' }); ok.value = 'Bank saved.'; emit('changed') } }
async function cashOut() {
  const b = props.ng.banks.find((x) => x.id === bankId.value)
  if (!b || !await askConfirm('Cash out ' + outAmt.value + ' ' + props.coin + ' to ' + b.bank_name + ' ••' + b.account_last4 + ' (' + b.account_name + ')' + (estOut.value ? ', about ' + ngn(estOut.value.get) : '') + '?')) return
  const r = await act('stable_ng_out', { bank_id: bankId.value, amount: Number(outAmt.value) })
  if (r) { outAmt.value = null; ok.value = 'Asked. Once approved, the naira is paid to your bank, usually within the hour.'; emit('changed') }
}
const copy = async (v: string, what: string) => { try { await navigator.clipboard.writeText(v); ok.value = what + ' copied.' } catch { /* copy by hand */ } }
const ngn = (v: number) => '₦' + Math.round(v).toLocaleString('en-NG')
const coins = (v: number) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const group = (n: string) => n.replace(/^(\d{4})(\d{3})(\d+)$/, '$1 $2 $3')
const initials = (n: string) => n.replace(/[^A-Za-z ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join('')
// The open transfer: which step it is on, and the time left to send.
const op = computed(() => (hideOpen.value ? null : props.ng.open))
const step = computed(() => { const o = op.value; if (!o) return 0; if (o.status === 'confirmed') return 4; const s = o.detail.busha.state; return s === 'awaiting_naira' ? 2 : 3 })
const now = ref(Date.now()); let clock: ReturnType<typeof setInterval> | null = null
onMounted(() => { clock = setInterval(() => (now.value = Date.now()), 1000) }); onBeforeUnmount(() => { if (clock) clearInterval(clock) })
const left = computed(() => { const e = op.value?.detail.busha.expires_at; return e ? Math.max(0, Math.round((Date.parse(e) - now.value) / 1000)) : 0 })
const total = computed(() => { const o = op.value; return o?.detail.busha.expires_at ? Math.max(60, (Date.parse(o.detail.busha.expires_at) - Date.parse(o.created_at)) / 1000) : 1800 })
const mmss = (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
const COIN_BG: Record<string, string> = { USDT: '#26a17b', USDC: '#2775ca' }
</script>
<template>
  <section class="pn nr">
    <!-- A transfer in progress -->
    <template v-if="tab === 'in' && op">
      <div class="hd"><div><h3>{{ step === 4 ? 'Done: ' + coins(Number(op.amount)) + ' ' + op.currency + ' added' : 'Transfer ' + ngn(op.detail.busha.ngn) }}</h3><p class="sub">{{ step === 2 ? 'From any Nigerian bank app. Use the exact amount.' : step === 3 ? 'We have your naira and are changing it now.' : 'It is in your balance.' }}</p></div>
        <button type="button" class="lk" @click="hideOpen = true">{{ step === 4 ? 'Add more' : 'Start a new one' }}</button></div>
      <div class="trk"><div v-for="(l, i) in ['Account ready', 'Your transfer', 'Converting', 'In your balance']" :key="l" :class="{ ok: step > i + 1 || step === 4, now: step === i + 1 && step < 4 }"><i>{{ step > i + 1 || step === 4 ? '✓' : '' }}</i>{{ l }}</div></div>
      <div v-if="step === 2" class="pay">
        <div class="l">
          <div class="kv"><span>Amount</span><b class="mono">{{ ngn(op.detail.busha.ngn) }}</b><button type="button" class="cp" @click="copy(String(op.detail.busha.ngn), 'Amount')">Copy</button></div>
          <div class="kv"><span>Account number</span><b class="mono">{{ group(op.detail.busha.account.number) }}</b><button type="button" class="cp" @click="copy(op.detail.busha.account.number, 'Account number')">Copy</button></div>
          <div class="kv"><span>Bank</span><b>{{ op.detail.busha.account.bank }}</b><span /></div>
          <div class="kv"><span>Account name</span><b>{{ op.detail.busha.account.name }}</b><span /></div>
        </div>
        <div v-if="op.detail.busha.expires_at" class="r"><div class="ring" :style="{ background: 'conic-gradient(#1c547d 0 ' + (left / total) * 100 + '%, #e6eef6 0 100%)' }"><b>{{ left ? mmss(left) : '0:00' }}</b></div><span class="sub">{{ left ? 'left to send' : 'Time is up. Start a new one.' }}</span></div>
      </div>
      <p class="sub">About <b>{{ coins(Number(op.amount)) }} {{ op.currency }}</b> lands in your balance a few minutes after. You can leave this page.</p>
    </template>

    <template v-else>
      <div class="hd"><div><h3>Naira</h3><p class="sub">Add naira to buy {{ coin }}, or cash your coins out to a Nigerian bank.</p></div>
        <div class="seg"><button type="button" :class="{ on: tab === 'in' }" @click="tab = 'in'">Add naira</button><button type="button" :class="{ on: tab === 'out' }" @click="tab = 'out'">Cash out</button></div></div>

      <template v-if="tab === 'in'">
        <div class="ft">
          <div class="box"><small>You send</small><label class="big"><em class="cu">₦</em><input v-model.number="amt" type="number" min="1000" step="1000" aria-label="Naira to send"></label>
            <div class="quick"><button v-for="q in [50000, 100000, 250000, 500000]" :key="q" type="button" :class="{ on: amt === q }" @click="amt = q">₦{{ q / 1000 }}k</button></div></div>
          <span class="arr" aria-hidden="true">→</span>
          <div class="box"><small>You get about</small><div class="ln"><span class="ic" :style="{ background: COIN_BG[coin] }">{{ coin === 'USDT' ? '₮' : '$' }}</span><b class="bigv">{{ est ? coins(est.get) : '—' }}<em>{{ coin }}</em></b></div><p class="sub">Kept in your secure vault</p></div>
        </div>
        <div class="sum"><div><span>Rate</span><b>{{ est?.rate ? ngn(est.rate) + ' per ' + coin : '—' }}</b></div><div><span>Fee</span><b>{{ est ? (est.fee ? ngn(est.fee) : 'None') : '—' }}</b></div><div><span>Arrives</span><b>Within minutes of your transfer</b></div></div>
        <div class="ac"><p>You'll get a bank account for this one transfer. The final amount uses the rate when your naira arrives.</p><button class="btn lg" type="button" :disabled="!!busy || !(Number(amt) >= 1000)" @click="start">{{ busy === 'stable_ng_in' ? 'Getting account…' : 'Get account number' }}</button></div>
      </template>

      <template v-else>
        <div class="ft">
          <div class="box"><small>You cash out</small><div class="ln"><span class="ic" :style="{ background: COIN_BG[coin] }">{{ coin === 'USDT' ? '₮' : '$' }}</span><label class="big"><input v-model.number="outAmt" type="number" min="1" step="any" placeholder="0.00" aria-label="Amount to cash out"><em class="cu2">{{ coin }}</em></label></div>
            <div class="quick"><button v-for="p in [0.25, 0.5]" :key="p" type="button" @click="outAmt = Math.floor(balance * p * 100) / 100">{{ p * 100 }}%</button><button type="button" @click="outAmt = Math.floor(balance * 100) / 100">All {{ coins(balance) }}</button></div></div>
          <span class="arr" aria-hidden="true">→</span>
          <div class="box"><small>Your bank gets about</small><b class="bigv">{{ estOut ? ngn(estOut.get) : '—' }}<em>NGN</em></b><p class="sub">{{ estOut?.fee ? 'After a ' + ngn(estOut.fee) + ' fee' : 'At today\'s rate' }}</p></div>
        </div>
        <p class="lbl">To</p>
        <div class="list">
          <label v-for="b in ng.banks" :key="b.id" class="bk" :class="{ on: bankId === b.id }"><input v-model="bankId" type="radio" :value="b.id" class="sr"><span class="av">{{ initials(b.bank_name) }}</span><span class="bx"><b>{{ b.bank_name }} ••{{ b.account_last4 }}</b><em>{{ b.account_name }}</em></span>
            <button class="lk red" type="button" @click.prevent="act('stable_ng_bank_remove', { bank_id: b.id }).then((r) => r && emit('changed'))">Remove</button><span class="rad" /></label>
          <button v-if="!add.open" type="button" class="add" @click="openAdd">+ Add a Nigerian bank</button>
          <div v-else class="fm">
            <select v-model="add.bank" aria-label="Bank"><option value="">Choose your bank</option><option v-for="b in list" :key="b.code" :value="b.code">{{ b.name }}</option></select>
            <input v-model="add.account" inputmode="numeric" maxlength="10" placeholder="Account number (10 digits)" aria-label="Account number">
            <p v-if="add.name" class="nm">✓ {{ add.name }}</p>
            <input v-model="add.code" inputmode="numeric" placeholder="Authenticator code" aria-label="Authenticator code">
            <div class="row"><button class="btn sm" type="button" :disabled="!!busy || !add.name || !add.code" @click="saveBank">Save bank</button><button class="lk" type="button" @click="add.open = false">Cancel</button></div>
          </div>
        </div>
        <div class="ac"><p>Every cash-out is approved by our team first, usually within the hour. The rate is set when your coins reach our exchange partner.</p><button class="btn lg" type="button" :disabled="!!busy || !Number(outAmt) || !bankId" @click="cashOut">Review cash-out</button></div>
      </template>
    </template>
    <p v-if="ok" class="okm">{{ ok }}</p><p v-if="msg" class="error">{{ msg }}</p>
  </section>
</template>
<style scoped>
.nr { display: flex; flex-direction: column; gap: 16px; }
.hd { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; } .hd h3 { margin: 0; font-size: 16px; }
.sub { font-size: 12.5px; color: var(--c-muted); margin: 3px 0 0; } .sub b { color: var(--c-ink); }
.seg { display: inline-flex; background: #f1f2f0; padding: 3px; } .seg button { background: none; border: 0; padding: 7px 14px; font: inherit; font-size: 13px; color: var(--c-ink-soft); cursor: pointer; } .seg button.on { background: #fff; color: var(--c-ink); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
.ft { display: grid; grid-template-columns: minmax(0, 1fr) 36px minmax(0, 1fr); align-items: center; gap: 10px; }
.box { border: 1px solid var(--c-rule-strong); padding: 14px 16px; background: #fff; min-width: 0; } .box small { display: block; font-size: 11.5px; color: var(--c-muted); text-transform: uppercase; letter-spacing: .04em; margin-bottom: 6px; }
.big { display: flex; align-items: baseline; gap: 4px; min-width: 0; } .big input { border: 0; outline: 0; font: inherit; font-size: 26px; font-weight: 600; width: 100%; min-width: 0; padding: 0; background: none; font-variant-numeric: tabular-nums; }
.cu { font-style: normal; font-size: 26px; font-weight: 600; } .cu2 { font-style: normal; font-size: 15px; color: var(--c-muted); }
.bigv { font-size: 26px; font-weight: 600; letter-spacing: -.01em; font-variant-numeric: tabular-nums; } .bigv em { font-style: normal; font-size: 15px; color: var(--c-muted); font-weight: 500; margin-left: 6px; }
.ln { display: flex; align-items: center; gap: 10px; min-width: 0; } .ic { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 14px; flex: none; }
.arr { width: 36px; height: 36px; border-radius: 50%; border: 1px solid var(--c-rule-strong); display: grid; place-items: center; color: var(--c-muted); background: #fff; }
.quick { display: flex; gap: 6px; margin-top: 10px; flex-wrap: wrap; } .quick button { font: inherit; font-size: 12px; border: 1px solid var(--c-rule-strong); padding: 4px 9px; background: #fff; color: var(--c-ink-soft); cursor: pointer; } .quick button.on { border-color: #9dbfdc; background: #f3f8fc; color: var(--c-blue-deep); }
.sum { border-top: 1px solid var(--c-rule); padding-top: 12px; display: grid; gap: 7px; font-size: 13px; } .sum div { display: flex; justify-content: space-between; gap: 12px; } .sum span { color: var(--c-muted); } .sum b { font-weight: 600; }
.ac { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; } .ac p { margin: 0; font-size: 12px; color: var(--c-muted); max-width: 440px; }
.btn.lg { padding: 11px 18px; font-size: 14px; }
.lbl { margin: 0 0 -8px; font-size: 12.5px; font-weight: 600; }
.list { display: grid; gap: 8px; }
.bk { display: flex; align-items: center; gap: 12px; border: 1px solid var(--c-rule-strong); padding: 12px 14px; background: #fff; cursor: pointer; } .bk.on { border-color: #9dbfdc; background: #f3f8fc; }
.sr { position: absolute; opacity: 0; pointer-events: none; }
.av { width: 34px; height: 34px; background: #e6eef6; color: var(--c-blue-deep); display: grid; place-items: center; font-weight: 700; font-size: 12px; flex: none; }
.bx { flex: 1; min-width: 0; display: flex; flex-direction: column; } .bx b { font-size: 13.5px; } .bx em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.rad { width: 16px; height: 16px; border-radius: 50%; border: 1.5px solid var(--c-rule-strong); flex: none; } .bk.on .rad { border: 5px solid var(--c-blue-deep); }
.add { border: 1px dashed var(--c-rule-strong); padding: 12px 14px; font: inherit; font-size: 13px; color: var(--c-blue-deep); background: none; cursor: pointer; }
.fm { display: grid; gap: 8px; border: 1px solid var(--c-rule); padding: 14px; } .fm input, .fm select { border: 1px solid var(--c-rule-strong); padding: 9px 10px; font: inherit; font-size: 13px; background: #fff; }
.nm { margin: 0; font-size: 13px; color: #2e7d4f; } .row { display: flex; gap: 10px; align-items: center; }
.lk { background: none; border: 0; padding: 0; color: var(--c-blue-deep); font: inherit; font-size: 12.5px; cursor: pointer; } .lk.red { color: var(--c-danger, #b42318); }
.trk { display: grid; grid-template-columns: repeat(4, 1fr); } .trk div { display: flex; flex-direction: column; align-items: center; gap: 6px; font-size: 12px; color: var(--c-muted); text-align: center; position: relative; }
.trk div::before { content: ''; position: absolute; top: 11px; left: -50%; right: 50%; height: 2px; background: var(--c-rule-strong); } .trk div:first-child::before { display: none; }
.trk i { width: 22px; height: 22px; border-radius: 50%; border: 2px solid var(--c-rule-strong); background: #fff; z-index: 1; display: grid; place-items: center; font-style: normal; font-size: 11px; }
.trk .ok i { background: #2e7d4f; border-color: #2e7d4f; color: #fff; } .trk .ok::before, .trk .now::before { background: #2e7d4f; } .trk .now i { border-color: var(--c-blue-deep); box-shadow: 0 0 0 4px #e6eef6; } .trk .now { color: var(--c-ink); font-weight: 600; }
.pay { display: grid; grid-template-columns: minmax(0, 1fr) 190px; border: 1px solid var(--c-rule-strong); } .pay .l { padding: 16px 20px; } .pay .r { background: #fafaf8; border-left: 1px solid var(--c-rule); padding: 16px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; text-align: center; }
.kv { display: grid; grid-template-columns: 120px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 9px 0; border-top: 1px solid var(--c-rule); font-size: 13.5px; } .kv:first-child { border-top: 0; padding-top: 0; } .kv > span { color: var(--c-muted); } .kv b { font-weight: 600; font-variant-numeric: tabular-nums; } .kv b.mono { font-size: 18px; letter-spacing: .04em; }
.cp { font: inherit; font-size: 12px; border: 1px solid var(--c-rule-strong); padding: 4px 9px; background: #fff; cursor: pointer; }
.ring { width: 76px; height: 76px; border-radius: 50%; display: grid; place-items: center; } .ring b { width: 62px; height: 62px; border-radius: 50%; background: #fafaf8; display: grid; place-items: center; font-size: 16px; font-variant-numeric: tabular-nums; }
@media (max-width: 700px) { .ft { grid-template-columns: 1fr; } .arr { margin: 0 auto; transform: rotate(90deg); } .pay { grid-template-columns: 1fr; } .pay .r { border-left: 0; border-top: 1px solid var(--c-rule); } .kv { grid-template-columns: 100px minmax(0, 1fr) auto; } }
</style>
