<script setup lang="ts">
// Money → Payees: who the company pays, and adding one (bank by ACH or wire, a USDC address; in Nigeria a Nigerian
// bank or a USDT/USDC address). Adding needs the person's authenticator code; new payees wait before first use.
// Aidi Business uses /api/money; an Aidi client's own Money pages use /api/w/money (AidiMoney provides it).
const mapi = inject<string>('moneyApi', '/api/money')
interface Payee { id: string; name: string; email: string | null; method: string; initials: string; detail: string; usable_from: string | null; last_at: string | null; last_amount: number | null }
const props = defineProps<{ canMove: boolean }>()
const emit = defineEmits<{ pay: [id: string] }>()
const { data, refresh } = await useFetch<{ country: 'US' | 'NG'; payees: Payee[]; usdt: boolean; naira: boolean; networks: { asset: string; network: string }[]; ready: boolean; usd: { provider: 'bridge' | 'juicyway'; ready: boolean; started: boolean; kyc_link: string | null; tos_link: string | null } | null }>(mapi + '/payees', { key: 'biz-payees' + mapi })
const us = computed(() => data.value?.country !== 'NG')
const show = ref('all'), q = ref(''), open = ref(false), busy = ref(false), msg = ref('')
const METHOD: Record<string, string> = { ach: 'ACH', wire: 'Wire', usdc: 'USDC', usdt: 'USDT', ngn: 'Nigerian bank' }
const list = computed(() => (data.value?.payees ?? []).filter((p) => (show.value === 'all' || (show.value === 'bank' ? ['ach', 'wire', 'ngn'].includes(p.method) : ['usdc', 'usdt'].includes(p.method))) && (!q.value || (p.name + ' ' + p.detail).toLowerCase().includes(q.value.toLowerCase()))))
const f = reactive({ name: '', email: '', method: '', bank: '', routing: '', account: '', type: 'checking', street: '', city: '', state: '', zip: '', network: '', address: '', bank_code: '', code: '' })
const methods = computed(() => (us.value ? [['ach', 'ACH', '1–3 business days'], ['wire', 'Wire', 'Same day'], ['usdc', 'USDC', 'Minutes']] : [...(data.value?.naira ? [['ngn', 'Nigerian bank', 'Same day']] : []), ['usdc', 'USDC', 'Minutes'], ...(data.value?.usdt ? [['usdt', 'USDT', 'Minutes']] : []), ...(data.value?.usd ? [['ach', 'US bank · ACH', '1–3 business days'], ['wire', 'US bank · wire', 'Same day']] : [])]) as [string, string, string][])
const nets = computed(() => (data.value?.networks ?? []).filter((n) => n.asset === (f.method === 'usdt' ? 'USDT' : 'USDC')))
watch(() => f.method, () => { f.network = nets.value[0]?.network ?? '' })
// Nigerian banks: the list, and the account name checked as they type the number.
const banks = ref<{ code: string; name: string }[]>([]), resolved = ref('')
watch(() => f.method, async (m) => { if (m === 'ngn' && !banks.value.length) banks.value = ((await $fetch<{ banks: { code: string; name: string }[] }>(mapi, { method: 'POST', body: { action: 'stable_ng_banks' } }).catch(() => ({ banks: [] }))).banks) })
watch(() => [f.bank_code, f.account], async () => {
  resolved.value = ''
  if (f.method !== 'ngn' || !f.bank_code || f.account.replace(/\D/g, '').length !== 10) return
  try { const r = await $fetch<{ account_name: string }>(mapi, { method: 'POST', body: { action: 'stable_ng_resolve', bank_code: f.bank_code, account: f.account } }); resolved.value = r.account_name; if (!f.name) f.name = r.account_name } catch { resolved.value = '' }
})
function start() { step.value = 1; Object.assign(f, { name: '', email: '', method: '', bank: '', routing: '', account: '', type: 'checking', street: '', city: '', state: '', zip: '', network: '', address: '', bank_code: '', code: '' }); msg.value = ''; open.value = true }
async function save() {
  busy.value = true; msg.value = ''
  try { await $fetch(mapi, { method: 'POST', body: { action: 'payee_add', ...f } }); open.value = false; await refresh() }
  catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save the payee.' } finally { busy.value = false }
}
async function remove(p: Payee) {
  if (!await askConfirm('Remove ' + p.name + '? Any scheduled payments to them are cancelled.', { ok: 'Remove', danger: true })) return
  await $fetch(mapi, { method: 'POST', body: { action: 'payee_remove', payee_id: p.id } }).catch(() => null); await refresh()
}
// Nigeria, US banks by Bridge: the one-time verification with the payout partner, in the account's own name.
const usdBlock = computed(() => !us.value && !!data.value?.usd && data.value.usd.provider === 'bridge' && !data.value.usd.ready)
const vBusy = ref(false)
async function verify() {
  vBusy.value = true; msg.value = ''
  try { await $fetch(mapi, { method: 'POST', body: { action: 'usd_out_start' } }); await refresh() } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.' } finally { vBusy.value = false }
}
// The new-payee form: pick how to pay (grouped), then the details for that method.
const step = ref(1)
function pick(m: string) { f.method = m; step.value = 2; msg.value = '' }
const groups = computed(() => {
  const ms = methods.value, by = (k: string[]) => ms.filter((m) => k.includes(m[0]))
  return (us.value ? [{ t: 'Bank', m: by(['ach', 'wire']) }, { t: 'Stablecoin', m: by(['usdc']) }] : [{ t: 'In Nigeria', m: by(['ngn']) }, { t: 'US banks, in dollars', m: by(['ach', 'wire']) }, { t: 'Stablecoin', m: by(['usdc', 'usdt']) }]).filter((g) => g.m.length)
})
const mLabel = computed(() => methods.value.find((m) => m[0] === f.method)?.slice(1) ?? ['', ''])
const ICON: Record<string, string> = {
  ach: '<path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18" />', wire: '<path d="M13 3L5 14h6l-1 7 8-11h-6z" />', ngn: '<path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18" />',
  usdc: '<circle cx="12" cy="12" r="9" /><path d="M14.5 9.5c-.4-.9-1.4-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.1 0-2.1-.6-2.5-1.5M12 6.5v1.5M12 16v1.5" />', usdt: '<circle cx="12" cy="12" r="9" /><path d="M8 8h8M12 8v9M8.5 11.5c1 .6 2.2.9 3.5.9s2.5-.3 3.5-.9" />'
}
const when = (s: string) => new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const money = (v: number) => '$' + v.toLocaleString('en-US', { maximumFractionDigits: 2 })
</script>

<template>
  <div class="mp">
    <div class="tb">
      <div class="flt"><button v-for="[k, l] in [['all', 'All ' + (data?.payees.length ?? 0)], ['bank', 'Banks'], ['coin', us ? 'USDC' : 'Stablecoins']]" :key="k" type="button" :class="{ on: show === k }" @click="show = k">{{ l }}</button></div>
      <div class="row"><input v-model="q" class="srch" placeholder="Search payees" aria-label="Search payees"><button v-if="canMove" type="button" class="btn" :disabled="!data?.ready" @click="start">＋ New payee</button></div>
    </div>

    <form v-if="open" class="card np" @submit.prevent="save">
      <div class="nph">
        <div><b>New payee</b><p class="mut sm">{{ step === 1 ? 'How will you pay them?' : 'Their details' }}</p></div>
        <ol class="pst"><li :class="{ on: step === 1, ok: step > 1 }"><i>{{ step > 1 ? '✓' : 1 }}</i>Method</li><li :class="{ on: step === 2 }"><i>2</i>Details</li></ol>
        <button type="button" class="x" aria-label="Close" @click="open = false">×</button>
      </div>

      <!-- 1. Method -->
      <div v-if="step === 1" class="grps">
        <div v-for="g in groups" :key="g.t" class="grp"><span class="gl">{{ g.t }}</span>
          <div class="tls"><button v-for="m in g.m" :key="m[0]" type="button" class="tl" @click="pick(m[0])">
            <span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICON[m[0]]" /></span>
            <span class="tx"><b>{{ m[1] }}</b><em>{{ m[2] }}</em></span><span class="ar">→</span></button></div>
        </div>
      </div>

      <!-- 2. Details -->
      <template v-else>
        <div class="pk"><span class="ic sm"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICON[f.method]" /></span><b>{{ mLabel[0] }}</b><em>{{ mLabel[1] }}</em><button type="button" class="lk" @click="step = 1">Change</button></div>

        <div v-if="(f.method === 'ach' || f.method === 'wire') && usdBlock" class="vfy">
          <ol><li :class="{ ok: data?.usd?.started }"><i>{{ data?.usd?.started ? '✓' : 1 }}</i>Start</li><li><i>2</i>Accept terms and verify</li><li><i>3</i>Add the US bank</li></ol>
          <div class="vt"><b>One-time check before paying US banks</b><p class="mut sm">Our US payout partner verifies your account in your own name. It takes a few minutes; then you add the bank here.</p></div>
          <div class="row">
            <template v-if="data?.usd?.started"><a v-if="data.usd.tos_link" class="btn secondary sm" :href="data.usd.tos_link" target="_blank" rel="noopener">Accept terms</a><a v-if="data.usd.kyc_link" class="btn sm" :href="data.usd.kyc_link" target="_blank" rel="noopener">Verify</a></template>
            <button type="button" class="btn sm" :class="{ secondary: data?.usd?.started }" :disabled="vBusy" @click="verify">{{ vBusy ? 'Checking…' : data?.usd?.started ? 'Check again' : 'Start' }}</button>
          </div>
        </div>
        <template v-else>
          <div class="fs"><span class="lg">Who</span>
            <div class="g2">
              <label>Name<input v-model="f.name" maxlength="120" :placeholder="f.method === 'ngn' ? 'Filled in from the bank' : 'Cooley LLP'" required></label>
              <label>Email for payment notices (optional)<input v-model="f.email" type="email" maxlength="200" placeholder="billing@example.com"></label>
            </div>
          </div>
          <template v-if="f.method === 'ach' || f.method === 'wire'">
            <div class="fs"><span class="lg">Bank</span>
              <div class="g3"><label>Bank name<input v-model="f.bank" maxlength="80" required></label><label>Routing number<input v-model="f.routing" inputmode="numeric" maxlength="9" placeholder="9 digits" required></label><label>Account number<input v-model="f.account" inputmode="numeric" maxlength="17" required></label></div>
              <div class="seg"><button type="button" :class="{ on: f.type === 'checking' }" @click="f.type = 'checking'">Checking</button><button type="button" :class="{ on: f.type === 'savings' }" @click="f.type = 'savings'">Savings</button></div>
            </div>
            <div class="fs"><span class="lg">Their address</span>
              <div class="g4"><label>Street<input v-model="f.street" maxlength="120" required></label><label>City<input v-model="f.city" maxlength="60" required></label><label>State<input v-model="f.state" maxlength="30" required></label><label>ZIP<input v-model="f.zip" maxlength="12" required></label></div>
            </div>
          </template>
          <div class="fs" v-else-if="f.method === 'ngn'"><span class="lg">Bank</span>
            <div class="g2"><label>Bank<select v-model="f.bank_code" required><option value="">Choose…</option><option v-for="b in banks" :key="b.code" :value="b.code">{{ b.name }}</option></select></label>
              <label>Account number<input v-model="f.account" inputmode="numeric" maxlength="10" placeholder="10 digits" required></label></div>
            <p v-if="resolved" class="rsv">✓ {{ resolved }}</p>
          </div>
          <div class="fs" v-else><span class="lg">Wallet</span>
            <div :class="us ? '' : 'g2'"><label v-if="!us">Network<select v-model="f.network"><option v-for="n in nets" :key="n.network" :value="n.network">{{ n.network }}</option></select></label>
              <label>{{ f.method.toUpperCase() }} address<input v-model="f.address" maxlength="120" spellcheck="false" placeholder="Paste it from the wallet you're paying" required></label></div>
            <p class="warn">Check every character. Money sent to a wrong address can't be recovered.</p>
          </div>
        </template>

        <div v-if="(f.method === 'ach' || f.method === 'wire') && usdBlock" class="nft one"><button type="button" class="btn secondary" @click="open = false">Close</button></div>
        <div v-else class="nft">
          <label class="code"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="5" y="11" width="14" height="10" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>Authenticator code</span><input v-model="f.code" inputmode="numeric" maxlength="8" autocomplete="one-time-code" placeholder="6 digits" required></label>
          <p class="mut sm">New payees can be paid after the waiting period (usually 48 hours).</p>
          <div class="row"><button type="button" class="btn secondary" @click="open = false">Cancel</button><button class="btn" :disabled="busy || ((f.method === 'ach' || f.method === 'wire') && usdBlock)">{{ busy ? 'Saving…' : 'Save payee' }}</button></div>
        </div>
        <p v-if="msg" class="error">{{ msg }}</p>
      </template>
    </form>

    <EmptyState v-if="data && !data.payees.length && !open" icon="contacts" title="No payees yet" :text="us ? 'Add the people and companies you pay: vendors, contractors, your payroll provider. By ACH, wire or USDC.' : 'Add the people and companies you pay: a Nigerian bank account, a USDT or USDC address' + (data?.usd ? ', or a US bank in dollars.' : '.')" />
    <div v-else class="grid">
      <div v-for="p in list" :key="p.id" class="card py">
        <div class="t"><span class="av">{{ p.initials }}</span><span><b>{{ p.name }}</b><em>{{ p.detail }}</em></span><button v-if="canMove" type="button" class="rm" aria-label="Remove" @click="remove(p)">×</button></div>
        <div><span class="chip">{{ METHOD[p.method] ?? p.method }}</span></div>
        <div class="f"><span class="mut">{{ p.usable_from ? 'Can be paid from ' + when(p.usable_from) : p.last_at ? 'Paid ' + new Date(p.last_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' · ' + money(p.last_amount ?? 0) : 'Not paid yet' }}</span>
          <button v-if="canMove && !p.usable_from" type="button" class="lk" @click="emit('pay', p.id)">Pay →</button></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mp { display: flex; flex-direction: column; gap: 14px; }
.tb { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; } .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.flt { display: flex; gap: 6px; } .flt button, .seg button { font: inherit; font-size: 12.5px; padding: 6px 11px; border: 1px solid var(--c-rule); background: #fff; color: var(--c-ink-soft); cursor: pointer; } .flt button.on, .seg button.on { border-color: #9dbfdc; background: #f3f8fc; color: var(--c-navy); }
.seg { display: flex; gap: 6px; }
.srch { border: 1px solid var(--c-rule); background: #fff; padding: 7px 11px; font: inherit; font-size: 12.5px; width: 220px; }
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.py { padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
.t { display: flex; align-items: center; gap: 12px; } .t > span:nth-child(2) { flex: 1; min-width: 0; display: flex; flex-direction: column; } .t b { font-weight: 500; } .t em { font-style: normal; font-size: 12px; color: var(--c-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.av { width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 600; color: var(--c-navy); background: #f1f1ee; flex: none; }
.rm { background: none; border: 0; color: var(--c-muted); font-size: 18px; cursor: pointer; align-self: flex-start; }
.chip { font-size: 11.5px; padding: 2px 8px; border: 1px solid var(--c-rule-strong); color: var(--c-ink-soft); }
.f { display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #f1efea; padding-top: 10px; font-size: 12.5px; } .mut { color: var(--c-muted); } .sm { font-size: 12.5px; margin: 3px 0 0; }
.lk { background: none; border: 0; padding: 0; font: inherit; font-size: 12.5px; color: var(--c-blue-deep); cursor: pointer; }
.add { padding: 20px 22px; display: flex; flex-direction: column; gap: 14px; } .ah { display: flex; justify-content: space-between; } .ah b { font-size: 15px; } .x { background: none; border: 0; font-size: 20px; cursor: pointer; color: var(--c-muted); align-self: flex-start; }
.mth { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; } .mth button { font: inherit; text-align: left; border: 1px solid var(--c-rule); background: #fff; padding: 11px 14px; cursor: pointer; display: flex; flex-direction: column; gap: 2px; } .mth b { font-weight: 500; font-size: 13.5px; } .mth span { font-size: 12px; color: var(--c-muted); } .mth button.on { border-color: #9dbfdc; background: #f3f8fc; }
.g2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; } .g3 { display: grid; grid-template-columns: 1.3fr 1fr 1fr; gap: 10px; } .g4 { display: grid; grid-template-columns: 2fr 1fr 1fr 0.8fr; gap: 10px; }
label { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--c-muted); }
input, select { font: inherit; font-size: 13.5px; padding: 9px 11px; border: 1px solid var(--c-rule-strong); background: #fff; color: var(--c-ink); width: 100%; box-sizing: border-box; }
small.ok { color: #17663a; font-size: 12px; } .note { margin: 0; font-size: 12px; color: var(--c-muted); }
.foot { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; border-top: 1px solid #f1efea; padding-top: 14px; } .code { width: 180px; } .error { margin: 0; flex: 1; }
@media (max-width: 960px) { .grid, .mth, .g2, .g3, .g4 { grid-template-columns: 1fr; } .srch { width: 100%; } }
.vfy { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; border: 1px solid #9dbfdc; background: #f3f8fc; padding: 14px 16px; } .vfy b { font-size: 13.5px; } .vfy p { margin: 3px 0 0; max-width: 560px; }
.np { padding: 0; display: flex; flex-direction: column; }
.nph { display: flex; align-items: center; gap: 20px; padding: 16px 22px; border-bottom: 1px solid var(--c-rule); } .nph > div { flex: 1; } .nph b { font-size: 15px; } .nph p { margin: 2px 0 0; }
.pst { list-style: none; margin: 0; padding: 0; display: flex; gap: 16px; font-size: 12.5px; color: var(--c-muted); } .pst li { display: flex; align-items: center; gap: 6px; } .pst i { width: 20px; height: 20px; border-radius: 50%; border: 1px solid var(--c-rule-strong); display: grid; place-items: center; font-style: normal; font-size: 11px; font-weight: 700; }
.pst li.on { color: var(--c-ink); font-weight: 600; } .pst li.on i { border-color: var(--c-blue-deep); color: var(--c-blue-deep); } .pst li.ok i { background: #2e7d4f; border-color: #2e7d4f; color: #fff; }
.grps { padding: 18px 22px 22px; display: flex; flex-direction: column; gap: 16px; }
.gl { display: block; font-size: 11.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--c-muted); margin-bottom: 8px; }
.tls { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.tl { display: flex; align-items: center; gap: 12px; border: 1px solid var(--c-rule); background: #fff; padding: 14px 16px; font: inherit; text-align: left; cursor: pointer; } .tl:hover { border-color: #9dbfdc; background: #f3f8fc; }
.ic { width: 36px; height: 36px; border-radius: 50%; background: #e6eef6; color: var(--c-blue-deep); display: grid; place-items: center; flex: none; } .ic svg { width: 18px; height: 18px; } .ic.sm { width: 28px; height: 28px; } .ic.sm svg { width: 15px; height: 15px; }
.tl .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; } .tl b { font-size: 13.5px; } .tl em { font-style: normal; font-size: 12px; color: var(--c-muted); } .ar { color: var(--c-muted); }
.pk { display: flex; align-items: center; gap: 10px; padding: 12px 22px; background: #fafbfc; border-bottom: 1px solid var(--c-rule); } .pk b { font-size: 13.5px; } .pk em { font-style: normal; font-size: 12px; color: var(--c-muted); flex: 1; }
.fs { padding: 16px 22px 0; display: flex; flex-direction: column; gap: 10px; min-width: 0; text-align: left; }
.lg { font-size: 11.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--c-muted); }
.nft.one { display: flex; justify-content: flex-end; }
.np label i { font-style: normal; color: var(--c-muted); }
.rsv { margin: 0; font-size: 12.5px; color: #17663a; font-weight: 600; } .warn { margin: 0; font-size: 12px; color: #a5620f; }
.vfy { margin: 18px 22px 0; border: 1px solid #9dbfdc; background: #f3f8fc; padding: 16px 18px; display: flex; flex-direction: column; align-items: flex-start; gap: 12px; text-align: left; }
.vfy ol { list-style: none; margin: 0; padding: 0; display: flex; gap: 18px; flex-wrap: wrap; font-size: 12.5px; color: var(--c-ink-soft); } .vfy ol li { display: flex; align-items: center; gap: 6px; } .vfy ol i { width: 20px; height: 20px; border-radius: 50%; border: 1px solid var(--c-blue-deep); color: var(--c-blue-deep); display: grid; place-items: center; font-style: normal; font-size: 11px; font-weight: 700; background: #fff; } .vfy ol li.ok i { background: #2e7d4f; border-color: #2e7d4f; color: #fff; }
.vt b { font-size: 13.5px; } .vt p { margin: 3px 0 0; }
.nft { display: grid; grid-template-columns: 200px minmax(0, 1fr) auto; align-items: end; gap: 16px; margin-top: 18px; padding: 14px 22px; border-top: 1px solid var(--c-rule); background: #fafbfc; } .nft p { margin: 0 0 9px; }
.code span { display: flex; align-items: center; gap: 6px; } .code svg { width: 13px; height: 13px; }
.np > .error { margin: 0; padding: 0 22px 14px; }
@media (max-width: 860px) { .tls { grid-template-columns: 1fr; } .nph { flex-wrap: wrap; } .nft { grid-template-columns: 1fr; } }
</style>
