<script setup lang="ts">
// US customers' own Bridge account: verify once with Bridge, then a US account number whose deposits arrive as USDC in
// the customer's Bridge wallet, and saved US banks for dollars out (chosen in Send, like a saved address).
interface B { started: boolean; status: string | null; kyc_link: string | null; tos_link: string | null; kyc_status: string | null; tos_status: string | null; wallet: { id: string; address: string; chain: string } | null
  deposit: { bank_name?: string; routing?: string; account?: string; beneficiary?: string; bank_address?: string; rails?: string[] } | null; banks: { id: string; label: string | null; usable_from: string }[] }
const props = defineProps<{ api: string; b: B; staff?: boolean; preview?: boolean }>()
const emit = defineEmits<{ (e: 'changed'): void }>()
const busy = ref(''), msg = ref(''), ok = ref(''), adding = ref(false)
const f = reactive({ owner: '', bank: '', routing: '', account: '', type: 'checking', street: '', city: '', state: '', zip: '', code: '' })
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.'
async function act(action: string, body: Record<string, unknown> = {}) {
  if (props.preview) { msg.value = 'Preview only.'; return null }
  busy.value = action; msg.value = ''; ok.value = ''
  try { const r = await $fetch<Record<string, any>>(props.api, { method: 'POST', body: { action, ...body } }); emit('changed'); return r } catch (e) { msg.value = err(e); return null } finally { busy.value = '' }
}
async function start() { const r = await act('bridge_start'); const l = r?.bridge?.kyc_link ?? r?.bridge?.tos_link; if (l) window.open(l, '_blank', 'noopener') }
async function addBank() { const r = await act('bridge_bank_add', { ...f }); if (r) { ok.value = 'Bank saved. You can cash out to it from ' + new Date(r.usable_from).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' (Send → choose the bank).'; adding.value = false; Object.assign(f, { owner: '', bank: '', routing: '', account: '', street: '', city: '', state: '', zip: '', code: '' }) } }
const copy = async (v?: string, what = 'It') => { if (v) try { await navigator.clipboard.writeText(v); ok.value = what + ' copied.' } catch { /* select and copy by hand */ } }
const steps = computed(() => [
  { k: 'start', t: props.b.started ? 'Started' : 'Start', d: 'Your US account is opened by a licensed partner, in your name', done: props.b.started, link: null as string | null },
  { k: 'tos', t: 'Accept the account terms', d: 'A short agreement on our partner\'s site', done: props.b.tos_status === 'approved', link: props.b.tos_link },
  { k: 'kyc', t: 'Confirm your identity', d: 'About 5 minutes, with your ID and a selfie', done: props.b.kyc_status === 'approved', link: props.b.kyc_link }
])
const nextK = computed(() => steps.value.find((x) => !x.done)?.k)
const done = computed(() => steps.value.filter((x) => x.done).length)
const rails = computed(() => [...new Set((props.b.deposit?.rails?.length ? props.b.deposit.rails : ['ach', 'wire']).map((x) => (/ach/i.test(x) ? 'ACH' : /wire/i.test(x) ? 'wire' : x)))].join(' or '))
const grp = (n?: string) => String(n ?? '').replace(/(\d{4})(?=\d)/g, '$1 ')
const bankName = (l: string | null) => String(l ?? '').replace(/^Bank /, '').replace(/ \(US dollars\)$/, '')
const ini = (l: string | null) => bankName(l).replace(/[^A-Za-z ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join('')
const copyAll = () => copy(['Bank: ' + (props.b.deposit?.bank_name ?? ''), 'Routing: ' + (props.b.deposit?.routing ?? ''), 'Account: ' + (props.b.deposit?.account ?? ''), 'Name: ' + (props.b.deposit?.beneficiary ?? '')].join('\n'), 'Account details')
const state = computed(() => (props.b.status === 'active' ? 'on' : props.b.status === 'rejected' ? 'bad' : props.b.started ? 'wait' : 'off'))
</script>
<template>
  <section class="pn bc">
    <div class="hd"><div><h3>US dollars</h3><p class="sub">{{ state === 'on' ? 'Dollars you send arrive as USDC. Cash out to your US bank any time.' : 'Get your own US account number: dollars you send arrive as USDC. Cash out to your US bank any time.' }}</p></div>
      <span class="pill" :class="state">{{ state === 'on' ? 'Ready' : state === 'bad' ? 'Not approved' : state === 'wait' ? done + ' of 3 done' : 'Not set up' }}</span></div>

    <template v-if="state !== 'on'">
      <p v-if="state === 'bad'" class="sub">Your account could not be approved. Your adviser will be in touch.</p>
      <div v-else class="stp">
        <div v-for="x in steps" :key="x.k" class="st" :class="{ ok: x.done, nx: x.k === nextK }">
          <span class="cb">{{ x.done ? '✓' : '' }}</span><div class="tx"><b>{{ x.t }}</b><em>{{ x.d }}</em></div>
          <template v-if="!staff && x.k === nextK">
            <button v-if="x.k === 'start'" class="btn sm" type="button" :disabled="!!busy" @click="start">{{ busy === 'bridge_start' ? 'Opening…' : 'Start' }}</button>
            <a v-else-if="x.link" class="btn sm" :href="x.link" target="_blank" rel="noopener">Continue</a>
          </template>
        </div>
      </div>
      <p v-if="b.started && state !== 'bad' && !staff" class="sub">Done it already? <button class="lk" type="button" :disabled="!!busy" @click="act('bridge_refresh')">{{ busy === 'bridge_refresh' ? 'Checking…' : 'Check again' }}</button></p>
    </template>

    <div v-else class="g2">
      <div class="us">
        <div class="top"><b>Your US account</b><button v-if="b.deposit?.account" class="cp" type="button" @click="copyAll">Copy all</button></div>
        <template v-if="b.deposit?.account">
          <div class="kv"><span>Routing</span><b class="mono">{{ b.deposit.routing }}</b><button class="cp" type="button" @click="copy(b.deposit.routing, 'Routing number')">Copy</button></div>
          <div class="kv"><span>Account</span><b class="mono">{{ grp(b.deposit.account) }}</b><button class="cp" type="button" @click="copy(b.deposit.account, 'Account number')">Copy</button></div>
          <div class="kv"><span>Bank</span><b>{{ b.deposit.bank_name }}</b><span /></div>
          <div class="kv"><span>Name</span><b>{{ b.deposit.beneficiary }}</b><span /></div>
          <p class="sub">{{ rails }} from a US bank in your name. Arrives as USDC, usually within a working day.</p>
        </template>
        <p v-else class="sub">Your account number is being opened. <button class="lk" type="button" :disabled="!!busy" @click="act('bridge_refresh')">Check again</button></p>
      </div>
      <div>
        <p class="lbl">Cash out to</p>
        <div class="list">
          <div v-for="k in b.banks" :key="k.id" class="bk"><span class="av">{{ ini(k.label) }}</span><span class="bx"><b>{{ bankName(k.label) }}</b><em>US dollars</em></span>
            <span class="pill" :class="new Date(k.usable_from) > new Date() ? 'wait' : 'on'">{{ new Date(k.usable_from) > new Date() ? 'From ' + new Date(k.usable_from).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'Ready' }}</span></div>
          <button v-if="!staff && !adding" type="button" class="add" @click="adding = true">+ Add a US bank</button>
          <div v-if="adding" class="fm">
            <input v-model="f.owner" placeholder="Name on the account" aria-label="Name on the account"><input v-model="f.bank" placeholder="Bank name" aria-label="Bank name">
            <div class="two"><input v-model="f.routing" inputmode="numeric" placeholder="Routing (9 digits)" aria-label="Routing number"><input v-model="f.account" inputmode="numeric" placeholder="Account number" aria-label="Account number"></div>
            <select v-model="f.type" aria-label="Account type"><option value="checking">Checking</option><option value="savings">Savings</option></select>
            <input v-model="f.street" placeholder="Street address" aria-label="Street address">
            <div class="three"><input v-model="f.city" placeholder="City" aria-label="City"><input v-model="f.state" placeholder="State" aria-label="State"><input v-model="f.zip" placeholder="ZIP" aria-label="ZIP"></div>
            <input v-model="f.code" inputmode="numeric" placeholder="Authenticator code" aria-label="Authenticator code">
            <div class="row"><button class="btn sm" type="button" :disabled="!!busy || !f.owner || !f.bank || !f.routing || !f.account || !f.code" @click="addBank">{{ busy === 'bridge_bank_add' ? 'Saving…' : 'Save bank' }}</button><button class="lk" type="button" @click="adding = false">Cancel</button></div>
            <p class="sub">Only the last four digits are kept here; the full details go to the partner that holds your account.</p>
          </div>
        </div>
        <p class="sub">To cash out, use <b>Send</b> and choose your bank. Your USDC is paid to it in dollars.</p>
      </div>
    </div>
    <p v-if="ok" class="okm">{{ ok }}</p><p v-if="msg" class="error">{{ msg }}</p>
  </section>
</template>
<style scoped>
.bc { display: flex; flex-direction: column; gap: 14px; }
.hd { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; } .hd h3 { margin: 0; font-size: 16px; }
.sub { font-size: 12.5px; color: var(--c-muted); margin: 3px 0 0; } .sub b { color: var(--c-ink); }
.pill { font-size: 11.5px; padding: 3px 9px; background: var(--c-paper-2); color: var(--c-muted); white-space: nowrap; } .pill.on { background: #eaf4ee; color: #2e7d4f; } .pill.wait { background: #fbf3e4; color: #8a5a12; } .pill.bad { background: #fdecea; color: #b42318; }
.stp { display: flex; flex-direction: column; }
.st { display: flex; gap: 14px; align-items: center; padding: 14px 0; border-top: 1px solid var(--c-rule); } .st:first-child { border-top: 0; } .st.nx { background: #f7f9fb; margin: 0 -22px; padding: 14px 22px; }
.cb { width: 24px; height: 24px; border-radius: 50%; border: 1.5px solid var(--c-rule-strong); display: grid; place-items: center; font-size: 12px; flex: none; background: #fff; } .st.ok .cb { background: #2e7d4f; border-color: #2e7d4f; color: #fff; } .st.nx .cb { border-color: var(--c-blue-deep); }
.tx { flex: 1; min-width: 0; } .tx b { display: block; font-size: 14px; font-weight: 600; } .tx em { font-style: normal; font-size: 12.5px; color: var(--c-muted); } .st.ok .tx b { color: var(--c-muted); font-weight: 500; }
.lk { background: none; border: 0; padding: 0; color: var(--c-blue-deep); font: inherit; font-size: 12.5px; cursor: pointer; } .lk:disabled { opacity: .5; }
.g2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.us { border: 1px solid var(--c-rule-strong); padding: 16px 18px; background: linear-gradient(180deg, #fff, #fafaf8); }
.top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; } .top b { font-size: 14px; }
.kv { display: grid; grid-template-columns: 70px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 9px 0; border-top: 1px solid var(--c-rule); font-size: 13.5px; } .kv > span { color: var(--c-muted); } .kv b { font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; } .kv b.mono { font-size: 16px; letter-spacing: .04em; }
.cp { font: inherit; font-size: 12px; border: 1px solid var(--c-rule-strong); padding: 4px 9px; background: #fff; cursor: pointer; }
.lbl { margin: 0 0 8px; font-size: 12.5px; font-weight: 600; }
.list { display: grid; gap: 8px; margin-bottom: 10px; }
.bk { display: flex; align-items: center; gap: 12px; border: 1px solid var(--c-rule-strong); padding: 12px 14px; background: #fff; }
.av { width: 34px; height: 34px; background: #e6eef6; color: var(--c-blue-deep); display: grid; place-items: center; font-weight: 700; font-size: 12px; flex: none; }
.bx { flex: 1; min-width: 0; display: flex; flex-direction: column; } .bx b { font-size: 13.5px; } .bx em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.add { border: 1px dashed var(--c-rule-strong); padding: 12px 14px; font: inherit; font-size: 13px; color: var(--c-blue-deep); background: none; cursor: pointer; }
.fm { display: grid; gap: 8px; border: 1px solid var(--c-rule); padding: 14px; } .fm input, .fm select { border: 1px solid var(--c-rule-strong); padding: 9px 10px; font: inherit; font-size: 13px; min-width: 0; background: #fff; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } .three { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 8px; } .row { display: flex; gap: 10px; align-items: center; }
@media (max-width: 760px) { .g2 { grid-template-columns: 1fr; } }
</style>
