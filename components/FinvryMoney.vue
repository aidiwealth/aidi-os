<script setup lang="ts">
// Finvry → Banking & Treasury → Money: open a money account (company details → business check → Aidi review), then
// hold dollars, USDC/USDT and naira, convert, send and cash out (the Stablecoins view, for the company).
const props = defineProps<{ canMove?: boolean }>()
const { data, refresh, pending } = await useFetch<Record<string, any>>('/api/money', { key: 'inv-/api/money' })
const busy = ref(''), msg = ref('')
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.'
async function act(action: string) {
  busy.value = action; msg.value = ''
  try { await $fetch('/api/money', { method: 'POST', body: { action } }); await refresh() } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
const country = computed(() => (data.value?.country ?? (data.value?.available?.NG && !data.value?.available?.US ? 'NG' : 'US')) as 'US' | 'NG')
const price = computed(() => data.value?.pricing?.[country.value] ?? { addon: 0, fee: 0 })
const cur = (v: number, c = country.value === 'NG' ? 'NGN' : 'USD') => (c === 'NGN' ? '₦' + Math.round(v).toLocaleString('en-NG') : '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const nextK = computed(() => (data.value?.steps ?? []).find((x: { done: boolean }) => !x.done)?.k)
const done = computed(() => (data.value?.steps ?? []).filter((x: { done: boolean }) => x.done).length)
const tre = computed(() => (data.value?.treasury?.plans ?? []).filter((p: { status: string }) => p.status === 'active'))
const treUsd = computed(() => tre.value.filter((p: { currency: string }) => p.currency !== 'NGN').reduce((s: number, p: { principal: number; earned: number }) => s + p.principal + p.earned, 0))
const treNgn = computed(() => tre.value.filter((p: { currency: string }) => p.currency === 'NGN').reduce((s: number, p: { principal: number; earned: number }) => s + p.principal + p.earned, 0))
</script>
<template>
  <div class="fm">
    <p v-if="msg" class="error">{{ msg }}</p>
    <div v-if="pending && !data" class="card mut">Loading…</div>

    <!-- Not open yet -->
    <section v-else-if="data && !data.open" class="card intro">
      <div class="ix"><h3>Open your money account</h3><p class="sub">Hold dollars, USDC and naira, pay anyone worldwide, and earn on idle cash. Run by Aidi Wealth.</p>
        <ul class="pts"><li><b>Runway in dollars</b><span>Keep cash in US dollars and USDC, and change naira when you need to.</span></li><li><b>Pay anyone</b><span>Contractors and suppliers, to a bank or a USDC/USDT wallet.</span></li><li><b>Receive from investors</b><span>Your own US account number; wires arrive as USDC.</span></li><li><b>Treasury</b><span>Fixed-rate plans of 3, 6 or 12 months on idle cash.</span></li></ul>
        <button v-if="canMove" class="btn" type="button" :disabled="!!busy || !(data.available?.US || data.available?.NG)" @click="act('open')">{{ busy === 'open' ? 'Opening…' : 'Open money account' }}</button>
        <p v-if="!(data.available?.US || data.available?.NG)" class="sub">Coming soon.</p><p v-else-if="!canMove" class="sub">Ask a company admin to open it.</p></div>
      <div class="px"><b>Pricing</b><dl><dt>Money account</dt><dd>{{ price.addon ? cur(price.addon) + ' / month' : 'Included' }}</dd><dt>Conversions</dt><dd>{{ price.fee ? price.fee + '% each' : 'No fee' }}</dd><dt>Sends</dt><dd>Network fee only</dd><dt>Treasury</dt><dd>Fixed rate, set per term</dd></dl></div>
    </section>

    <!-- Opening -->
    <section v-else-if="data && !data.live" class="g">
      <div class="card">
        <div class="hd"><div><h3>{{ data.suspended ? 'Your money account is paused' : 'Opening your money account' }}</h3><p class="sub">{{ data.suspended ? 'The monthly fee could not be collected. Top up your wallet in Billing and it reopens.' : data.status === 'paused' ? 'Paused by Aidi. We will be in touch.' : 'A few steps, then your account details appear here.' }}</p></div><span class="pill w">{{ done }} of {{ data.steps.length }} done</span></div>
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
      <div class="card px"><b>Pricing</b><dl><dt>Money account</dt><dd>{{ price.addon ? cur(price.addon) + ' / month' : 'Included' }}</dd><dt>Conversions</dt><dd>{{ price.fee ? price.fee + '% each' : 'No fee' }}</dd><dt>Sends</dt><dd>Network fee only</dd><dt>Treasury</dt><dd>Fixed rate, set per term</dd></dl></div>
    </section>

    <!-- Open -->
    <template v-else-if="data">
      <div class="strip">
        <div><span>Money account</span><b>{{ cur(data.totals?.usd ?? 0, 'USD') }}</b><em>US dollars, USDC and USDT</em></div>
        <div v-if="country === 'NG' || data.totals?.ngn"><span>Naira</span><b>{{ cur(data.totals?.ngn ?? 0, 'NGN') }}</b><em>held for you</em></div>
        <div><span>Treasury</span><b>{{ cur(treUsd, 'USD') }}<template v-if="treNgn"> · {{ cur(treNgn, 'NGN') }}</template></b><em>{{ tre.length ? tre.length + ' plan' + (tre.length === 1 ? '' : 's') + ' earning a fixed rate' : 'No plans yet' }}</em></div>
        <div><span>Who holds it</span><b class="sm2">{{ country === 'NG' ? 'Aidi Technology Ltd' : 'Aidi Wealth LLC' }}</b><em>with a regulated custodian</em></div>
      </div>
      <StableWallet api="/api/money" :preview="!canMove" />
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
</style>
