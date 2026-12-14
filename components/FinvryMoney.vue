<script setup lang="ts">
// Aidi Business → Banking & Treasury → Money (Aidi Money): open an account (company details → business check → Aidi
// review), then the Money pages (BizMoney: overview, transactions, payees, statements, send). US companies: dollars and USDC held by Bridge in the company's own name.
// Nigerian companies: naira and stablecoins held by Aidi Technology Limited. Hidden entirely when switched off.
const props = defineProps<{ canMove?: boolean }>()
const { data, refresh, pending } = await useFetch<Record<string, any>>('/api/money', { key: 'inv-/api/money' })
const busy = ref(''), msg = ref('')
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.'
async function act(action: string) {
  busy.value = action; msg.value = ''
  try { await $fetch('/api/money', { method: 'POST', body: { action } }); await refresh() } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
const country = computed(() => (data.value?.country ?? 'US') as 'US' | 'NG')
const us = computed(() => country.value === 'US')
const price = computed(() => (data.value?.pricing ?? { addon: 0, fee: 0 }) as { addon: number; fee: number })
const cur = (v: number, c = us.value ? 'USD' : 'NGN') => (c === 'NGN' ? '₦' + Math.round(v).toLocaleString('en-NG') : '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const nextK = computed(() => (data.value?.steps ?? []).find((x: { done: boolean }) => !x.done)?.k)
const done = computed(() => (data.value?.steps ?? []).filter((x: { done: boolean }) => x.done).length)
const IC = {
  dollar: '<path d="M12 3v18M16.5 7.5c0-1.7-2-3-4.5-3s-4.5 1.3-4.5 3 2 2.6 4.5 3 4.5 1.3 4.5 3-2 3-4.5 3-4.5-1.3-4.5-3" />',
  send: '<path d="M4 12l16-8-6 16-2.5-6.5z" /><path d="M11.5 13.5L20 4" />',
  inbox: '<path d="M4 13l2.5-7h11l2.5 7v6H4z" /><path d="M4 13h5l1 2h4l1-2h5" />',
  doc: '<path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M10 12h5M10 16h5" />',
  swap: '<path d="M7 7h12l-3-3M17 17H5l3 3" />'
}
const FEATS = computed<[string, string, string][]>(() => us.value
  ? [['Runway in dollars', 'US dollars and USDC, side by side.', IC.dollar], ['Pay anyone', 'ACH, wire or USDC, with repeat payments.', IC.send], ['Receive from investors', 'Your own account number for wires and ACH.', IC.inbox], ['Statements', 'Monthly PDF, CSV and QuickBooks.', IC.doc]]
  : [['Naira in', 'Receive by bank transfer.', IC.inbox], ['Hold and convert', 'USDC or USDT, changed in minutes.', IC.swap], ['Pay anyone', 'Nigerian banks or a stablecoin wallet.', IC.send], ['Statements', 'Monthly PDF, CSV and QuickBooks.', IC.doc]])
const TRUST = computed(() => us.value
  ? ['Held in your company\'s name by a licensed partner', 'Aidi never holds your money', 'New payees need your authenticator code']
  : ['Run by Aidi Technology Limited', 'Payout accounts checked before money moves', 'New payees need your authenticator code'])
const PREVIEW = computed(() => us.value ? [['Routing number', '•••• ••••'], ['Account number', '•••• •••• ••••'], ['USDC address', '0x•••• ••••']] : [['Naira account', '•••• •••• ••'], ['USDC address', '0x•••• ••••'], ['USDT address', 'T•••• ••••']])
const HOW = computed<[string, string][]>(() => us.value
  ? [['Open', 'One click, here'], ['Verify the company', 'Details, owners and a few documents'], ['Aidi review', 'Usually within a working day'], ['Account number', 'Add money and start paying']]
  : [['Open', 'One click, here'], ['Aidi review', 'Usually within a working day'], ['Ready', 'Naira and stablecoin details appear']])
</script>
<template>
  <div class="fm">
    <p v-if="msg" class="error">{{ msg }}</p>
    <div v-if="pending && !data" class="card mut">Loading…</div>

    <!-- Not open yet -->
    <section v-else-if="data && !data.open" class="card in2">
      <div class="top">
        <div class="cp">
          <span class="eyb">Aidi Money</span>
          <h3>{{ us ? 'A US dollar account for your company' : 'Naira and stablecoins for your company' }}</h3>
          <p>{{ us ? 'Hold runway in dollars and USDC, pay anyone and receive from investors, in an account in your company\'s own name.' : 'Receive naira, hold USDC or USDT, change between them and pay suppliers, from one place.' }}</p>
          <div class="cta">
            <button v-if="canMove" class="btn" type="button" :disabled="!!busy" @click="act('open')">{{ busy === 'open' ? 'Opening…' : 'Open Aidi Money' }}</button>
            <span v-if="canMove" class="sm">{{ us ? 'About 10 minutes to apply' : 'A few minutes to apply' }} · no minimum balance</span>
            <span v-else class="sm">Ask a company admin to open it.</span>
          </div>
          <ul class="trust">
            <li v-for="t in TRUST" :key="t"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{{ t }}</li>
          </ul>
        </div>
        <div class="pv" aria-hidden="true">
          <div class="pvh"><span>{{ us ? 'Checking · US dollars' : 'Naira and stablecoins' }}</span><i>Preview</i></div>
          <b class="pvb">{{ us ? '$0' : '₦0' }}<small>.00</small></b>
          <div v-for="[l, v] in PREVIEW" :key="l" class="pvl"><span>{{ l }}</span><em>{{ v }}</em></div>
          <p>Your own details appear here once the account opens.</p>
        </div>
      </div>
      <div class="ft4">
        <div v-for="[t, d, ic] in FEATS" :key="t"><span class="fi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ic" /></span><b>{{ t }}</b><em>{{ d }}</em></div>
      </div>
      <div class="how">
        <span class="cap">How it opens</span>
        <ol><li v-for="([t, d], i) in HOW" :key="t"><i>{{ i + 1 }}</i><div><b>{{ t }}</b><em>{{ d }}</em></div></li></ol>
      </div>
      <div class="prc">
        <div><span>Aidi Money</span><b>{{ price.addon ? cur(price.addon) + ' / month' : 'Included in your plan' }}</b></div>
        <div><span>{{ us ? 'Money in and out' : 'Conversions' }}</span><b>{{ price.fee ? price.fee + '% each' : 'No fee' }}</b></div>
        <div><span>Sends</span><b>Network fee only</b></div>
      </div>
    </section>

    <!-- Opening -->
    <section v-else-if="data && !data.live" class="g">
      <div class="card">
        <div class="hd"><div><h3>{{ data.suspended ? 'Aidi Money is paused' : 'Opening Aidi Money' }}</h3><p class="sub">{{ data.suspended ? 'The monthly fee could not be collected. Top up your wallet in Billing and it reopens.' : data.status === 'paused' ? 'Paused by Aidi. We will be in touch.' : 'A few steps, then your account details appear here.' }}</p></div><span class="pill w">{{ done }} of {{ data.steps.length }} done</span></div>
        <div class="stp">
          <div v-for="s in data.steps" :key="s.k" class="st" :class="{ ok: s.done, nx: s.k === nextK }">
            <span class="cb">{{ s.done ? '✓' : '' }}</span><div class="tx"><b>{{ s.t }}</b><em>{{ s.d }}</em></div>
            <template v-if="s.k === 'verify' && !s.done && canMove && data.bridge_links">
              <a v-if="data.bridge_links.tos" class="btn sm secondary" :href="data.bridge_links.tos" target="_blank" rel="noopener">Accept terms</a>
              <a v-if="data.bridge_links.kyc" class="btn sm" :href="data.bridge_links.kyc" target="_blank" rel="noopener">Verify business</a>
            </template>
            <span v-else-if="s.k === 'review' && !s.done && s.k === nextK" class="pill w">In review</span>
          </div>
        </div>
        <p v-if="data.bridge_links" class="sub">Done it already? <button class="lk" type="button" :disabled="!!busy" @click="act('bridge_refresh')">{{ busy === 'bridge_refresh' ? 'Checking…' : 'Check again' }}</button></p>
      </div>
      <div class="card px"><b>Pricing</b><dl><dt>Aidi Money</dt><dd>{{ price.addon ? cur(price.addon) + ' / month' : 'Included' }}</dd><dt>{{ us ? 'Money in and out' : 'Conversions' }}</dt><dd>{{ price.fee ? price.fee + '% each' : 'No fee' }}</dd><dt>Sends</dt><dd>Network fee only</dd></dl></div>
      <KybForm v-if="data.kyb && data.status !== 'paused' && !data.suspended" class="kbw" api="/api/money" upload="/api/money/kyb-doc" :kyb="data.kyb" :staff="!canMove" @changed="refresh()" />
    </section>

    <!-- Open -->
    <template v-else-if="data">
      <BizMoney :view="data" :can-move="!!canMove" @refresh="refresh()" />
      <section v-if="data.invite" class="card inv"><div><b>Aidi, by invitation</b><p class="sub">Private wealth management for founders: your personal investments, plan and accounts in one place.</p></div><a class="btn secondary sm" :href="data.invite.url" target="_blank" rel="noopener">See Aidi</a></section>
    </template>
  </div>
</template>
<style scoped>
.kbw { grid-column: 1 / -1; }
.fm { display: flex; flex-direction: column; gap: 16px; }
.card h3 { margin: 0; font-size: 16px; } .sub { font-size: 12.5px; color: var(--c-muted); margin: 4px 0 0; }
.px b { font-size: 14px; }
dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px 16px; margin: 14px 0 0; font-size: 13px; } dt { color: var(--c-muted); white-space: nowrap; } dd { margin: 0; font-weight: 600; text-align: right; }
.g { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 16px; align-items: start; }
.hd { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 6px; }
.pill { font-size: 11.5px; padding: 3px 9px; white-space: nowrap; } .pill.w { color: #8a5a12; font-weight: 600; font-size: 12.5px; padding: 2px 0 0; }
.stp { display: flex; flex-direction: column; margin: 8px -22px 0; border-top: 1px solid var(--c-rule); border-bottom: 1px solid var(--c-rule); }
.st { display: flex; gap: 14px; align-items: center; padding: 14px 22px; border-top: 1px solid var(--c-rule); } .st:first-child { border-top: 0; } .st.nx { background: #f7f9fb; }
.cb { width: 24px; height: 24px; border-radius: 50%; border: 1.5px solid var(--c-rule-strong); display: grid; place-items: center; font-size: 12px; flex: none; background: #fff; } .st.ok .cb { background: #2e7d4f; border-color: #2e7d4f; color: #fff; } .st.nx .cb { border-color: var(--c-blue-deep); }
.tx { flex: 1; min-width: 0; } .tx b { display: block; font-size: 14px; font-weight: 600; } .tx em { font-style: normal; font-size: 12.5px; color: var(--c-muted); } .st.ok .tx b { color: var(--c-muted); font-weight: 500; }
.lk { background: none; border: 0; padding: 0; color: var(--c-blue-deep); font: inherit; font-size: 12.5px; cursor: pointer; }
@media (max-width: 860px) { .g { grid-template-columns: 1fr; } }
.inv { display: flex; justify-content: space-between; align-items: center; gap: 16px; } .inv b { font-size: 14px; }
.in2 { padding: 0; display: flex; flex-direction: column; }
.in2 .top { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 32px; padding: 28px 28px 24px; align-items: center; }
.eyb { font-size: 11.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--c-blue-deep); }
.cp h3 { font-size: 22px; margin: 8px 0 8px; letter-spacing: -.01em; } .cp > p { margin: 0; font-size: 14px; color: var(--c-ink-soft); line-height: 1.55; max-width: 520px; }
.cta { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin: 20px 0 16px; } .sm { font-size: 12.5px; color: var(--c-muted); }
.trust { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; } .trust li { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--c-ink-soft); } .trust svg { width: 14px; height: 14px; color: #2e7d4f; flex: none; }
.pv { border: 1px solid var(--c-rule); background: #fafbfc; padding: 18px 20px; display: flex; flex-direction: column; gap: 8px; }
.pvh { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--c-muted); } .pvh i { font-style: normal; font-size: 11px; border: 1px solid var(--c-rule-strong); padding: 1px 7px; }
.pvb { font-size: 30px; font-weight: 600; letter-spacing: -.01em; color: var(--c-ink); margin-bottom: 4px; } .pvb small { font-size: 16px; color: var(--c-muted); }
.pvl { display: flex; justify-content: space-between; gap: 12px; padding: 9px 0; border-top: 1px solid var(--c-rule); font-size: 12.5px; } .pvl span { color: var(--c-muted); } .pvl em { font-style: normal; letter-spacing: .08em; color: var(--c-ink-soft); }
.pv p { margin: 4px 0 0; font-size: 11.5px; color: var(--c-muted); }
.ft4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-top: 1px solid var(--c-rule); }
.ft4 > div { padding: 18px 22px; display: flex; flex-direction: column; gap: 4px; } .ft4 > div + div { border-left: 1px solid var(--c-rule); }
.fi { width: 32px; height: 32px; border-radius: 50%; background: #e6eef6; color: var(--c-blue-deep); display: grid; place-items: center; margin-bottom: 6px; } .fi svg { width: 16px; height: 16px; }
.ft4 b { font-size: 13.5px; } .ft4 em { font-style: normal; font-size: 12.5px; color: var(--c-muted); line-height: 1.45; }
.how { border-top: 1px solid var(--c-rule); padding: 18px 28px; display: flex; flex-direction: column; gap: 12px; }
.cap { font-size: 11.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--c-muted); }
.how ol { list-style: none; margin: 0; padding: 0; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 16px; }
.how li { display: flex; gap: 10px; align-items: flex-start; position: relative; } .how i { width: 22px; height: 22px; border-radius: 50%; border: 1px solid var(--c-blue-deep); color: var(--c-blue-deep); font-style: normal; font-size: 11.5px; font-weight: 700; display: grid; place-items: center; flex: none; }
.how li div { display: flex; flex-direction: column; } .how b { font-size: 13px; } .how em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.prc { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--c-rule); background: #fafbfc; }
.prc > div { padding: 14px 28px; display: flex; justify-content: space-between; align-items: baseline; gap: 12px; } .prc > div + div { border-left: 1px solid var(--c-rule); } .prc span { font-size: 12.5px; color: var(--c-muted); } .prc b { font-size: 13px; }
@media (max-width: 860px) { .in2 .top { grid-template-columns: 1fr; padding: 22px 18px; } .ft4 { grid-template-columns: 1fr 1fr; } .ft4 > div:nth-child(3) { border-left: 0; } .ft4 > div:nth-child(n+3) { border-top: 1px solid var(--c-rule); } .how { padding: 16px 18px; } .how ol { grid-auto-flow: row; } .prc { grid-template-columns: 1fr; } .prc > div + div { border-left: 0; border-top: 1px solid var(--c-rule); } .prc > div { padding: 12px 18px; } }
</style>
