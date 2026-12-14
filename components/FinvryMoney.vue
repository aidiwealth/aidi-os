<script setup lang="ts">
// Aidi Business → Banking & Treasury → Money (Aidi Money): open an account (company details → business check → Aidi
// review), then hold, receive and send. US companies: dollars and USDC held by Bridge in the company's own name.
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
const tre = computed(() => (data.value?.treasury?.plans ?? []).filter((p: { status: string }) => p.status === 'active'))
const treNgn = computed(() => tre.value.reduce((s: number, p: { principal: number; earned: number | null }) => s + p.principal + (p.earned ?? 0), 0))
const POINTS = computed(() => us.value
  ? [['Runway in dollars', 'Keep cash in US dollars and USDC, in your company\'s own account.'], ['Pay anyone', 'Contractors and suppliers, to a US bank or a USDC wallet.'], ['Receive from investors', 'Your own US account number; wires and ACH arrive as USDC.'], ['Held in your name', 'Bridge, a licensed partner, holds the money for your company. Aidi never holds it.']]
  : [['Naira and stablecoins', 'Receive naira, hold USDC or USDT, and change between them.'], ['Pay anyone', 'Suppliers in Nigeria by bank transfer, or anyone by USDC wallet.'], ['Receive from investors', 'Stablecoin addresses for investors abroad.'], ['Treasury', 'Fixed-rate plans on idle cash, where switched on.']])
</script>
<template>
  <div class="fm">
    <p v-if="msg" class="error">{{ msg }}</p>
    <div v-if="pending && !data" class="card mut">Loading…</div>

    <!-- Not open yet -->
    <section v-else-if="data && !data.open" class="card intro">
      <div class="ix"><h3>Open Aidi Money</h3><p class="sub">{{ us ? 'A US dollar account for your company, with USDC, payouts and your own account number.' : 'Naira and stablecoins for your company: receive, hold, convert and pay.' }}</p>
        <ul class="pts"><li v-for="[t, d] in POINTS" :key="t"><b>{{ t }}</b><span>{{ d }}</span></li></ul>
        <button v-if="canMove" class="btn" type="button" :disabled="!!busy" @click="act('open')">{{ busy === 'open' ? 'Opening…' : 'Open Aidi Money' }}</button>
        <p v-else class="sub">Ask a company admin to open it.</p></div>
      <div class="px"><b>Pricing</b><dl><dt>Aidi Money</dt><dd>{{ price.addon ? cur(price.addon) + ' / month' : 'Included' }}</dd><dt>{{ us ? 'Money in and out' : 'Conversions' }}</dt><dd>{{ price.fee ? price.fee + '% each' : 'No fee' }}</dd><dt>Sends</dt><dd>Network fee only</dd></dl></div>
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
    </section>

    <!-- Open -->
    <template v-else-if="data">
      <div class="strip">
        <div><span>{{ us ? 'Balance' : 'Stablecoins' }}</span><b>{{ cur(data.totals?.usd ?? 0, 'USD') }}</b><em>{{ us ? 'USDC, worth US dollars one for one' : 'USDC and USDT' }}</em></div>
        <div v-if="!us"><span>Naira</span><b>{{ cur(data.totals?.ngn ?? 0, 'NGN') }}</b><em>ready to send or convert</em></div>
        <div v-if="!us && data.treasury?.on"><span>Treasury</span><b>{{ cur(treNgn, 'NGN') }}</b><em>{{ tre.length ? tre.length + ' plan' + (tre.length === 1 ? '' : 's') : 'No plans yet' }}</em></div>
        <div><span>Held by</span><b class="sm2">{{ us ? 'Bridge, in your name' : 'Aidi Technology Ltd' }}</b><em>{{ us ? 'A licensed partner. Aidi never holds it.' : 'Stablecoins with a qualified custodian' }}</em></div>
      </div>
      <StableWallet api="/api/money" :preview="!canMove" />
      <section v-if="data.invite" class="card inv"><div><b>Aidi, by invitation</b><p class="sub">Private wealth management for founders: your personal investments, plan and accounts in one place.</p></div><a class="btn secondary sm" :href="data.invite.url" target="_blank" rel="noopener">See Aidi</a></section>
    </template>
  </div>
</template>
<style scoped>
.fm { display: flex; flex-direction: column; gap: 16px; }
.card h3 { margin: 0; font-size: 16px; } .sub { font-size: 12.5px; color: var(--c-muted); margin: 4px 0 0; }
.intro { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 28px; align-items: start; }
.pts { list-style: none; padding: 0; margin: 18px 0; display: grid; grid-template-columns: 1fr 1fr; gap: 14px 20px; } .pts b { display: block; font-size: 13.5px; } .pts span { font-size: 12.5px; color: var(--c-muted); }
.px b { font-size: 14px; } .intro .px { border-left: 1px solid var(--c-rule); padding-left: 24px; }
dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px 16px; margin: 14px 0 0; font-size: 13px; } dt { color: var(--c-muted); white-space: nowrap; } dd { margin: 0; font-weight: 600; text-align: right; }
.g { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 16px; align-items: start; }
.hd { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 6px; }
.pill { font-size: 11.5px; padding: 3px 9px; white-space: nowrap; } .pill.w { color: #8a5a12; font-weight: 600; font-size: 12.5px; padding: 2px 0 0; }
.stp { display: flex; flex-direction: column; margin: 8px -22px 0; border-top: 1px solid var(--c-rule); border-bottom: 1px solid var(--c-rule); }
.st { display: flex; gap: 14px; align-items: center; padding: 14px 22px; border-top: 1px solid var(--c-rule); } .st:first-child { border-top: 0; } .st.nx { background: #f7f9fb; }
.cb { width: 24px; height: 24px; border-radius: 50%; border: 1.5px solid var(--c-rule-strong); display: grid; place-items: center; font-size: 12px; flex: none; background: #fff; } .st.ok .cb { background: #2e7d4f; border-color: #2e7d4f; color: #fff; } .st.nx .cb { border-color: var(--c-blue-deep); }
.tx { flex: 1; min-width: 0; } .tx b { display: block; font-size: 14px; font-weight: 600; } .tx em { font-style: normal; font-size: 12.5px; color: var(--c-muted); } .st.ok .tx b { color: var(--c-muted); font-weight: 500; }
.lk { background: none; border: 0; padding: 0; color: var(--c-blue-deep); font: inherit; font-size: 12.5px; cursor: pointer; }
.strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); background: #fff; border: 1px solid var(--c-rule); }
.strip > div { padding: 18px 22px; border-left: 1px solid var(--c-rule); display: flex; flex-direction: column; gap: 4px; min-width: 0; } .strip > div:first-child { border-left: 0; }
.strip span { font-size: 12.5px; color: var(--c-muted); } .strip b { font-size: 22px; line-height: 30px; font-weight: 600; letter-spacing: -.01em; font-variant-numeric: tabular-nums; } .strip b.sm2 { font-size: 16px; } .strip em { font-style: normal; font-size: 12px; color: var(--c-muted); }
@media (max-width: 860px) { .intro, .g, .pts { grid-template-columns: 1fr; } .intro .px { border-left: 0; padding-left: 0; border-top: 1px solid var(--c-rule); padding-top: 16px; } .strip > div { border-left: 0; border-top: 1px solid var(--c-rule); } .strip > div:first-child { border-top: 0; } }
.inv { display: flex; justify-content: space-between; align-items: center; gap: 16px; } .inv b { font-size: 14px; }
</style>
