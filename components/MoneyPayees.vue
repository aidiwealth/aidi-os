<script setup lang="ts">
// Money → Payees: who the company pays, and adding one (bank by ACH or wire, a USDC address; in Nigeria a Nigerian
// bank or a USDT/USDC address). Adding needs the person's authenticator code; new payees wait before first use.
// Aidi Business uses /api/money; an Aidi client's own Money pages use /api/w/money (AidiMoney provides it).
const mapi = inject<string>('moneyApi', '/api/money')
interface Payee { id: string; name: string; email: string | null; method: string; initials: string; detail: string; usable_from: string | null; last_at: string | null; last_amount: number | null }
const props = defineProps<{ canMove: boolean }>()
const emit = defineEmits<{ pay: [id: string] }>()
const { data, refresh } = await useFetch<{ country: 'US' | 'NG'; payees: Payee[]; usdt: boolean; naira: boolean; networks: { asset: string; network: string }[]; ready: boolean }>(mapi + '/payees', { key: 'biz-payees' + mapi })
const us = computed(() => data.value?.country !== 'NG')
const show = ref('all'), q = ref(''), open = ref(false), busy = ref(false), msg = ref('')
const METHOD: Record<string, string> = { ach: 'ACH', wire: 'Wire', usdc: 'USDC', usdt: 'USDT', ngn: 'Nigerian bank' }
const list = computed(() => (data.value?.payees ?? []).filter((p) => (show.value === 'all' || (show.value === 'bank' ? ['ach', 'wire', 'ngn'].includes(p.method) : ['usdc', 'usdt'].includes(p.method))) && (!q.value || (p.name + ' ' + p.detail).toLowerCase().includes(q.value.toLowerCase()))))
const f = reactive({ name: '', email: '', method: '', bank: '', routing: '', account: '', type: 'checking', street: '', city: '', state: '', zip: '', network: '', address: '', bank_code: '', code: '' })
const methods = computed(() => (us.value ? [['ach', 'ACH', '1–3 business days'], ['wire', 'Wire', 'Same day'], ['usdc', 'USDC', 'Minutes']] : [...(data.value?.naira ? [['ngn', 'Nigerian bank', 'Same day']] : []), ['usdc', 'USDC', 'Minutes'], ...(data.value?.usdt ? [['usdt', 'USDT', 'Minutes']] : [])]) as [string, string, string][])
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
function start() { Object.assign(f, { name: '', email: '', method: methods.value[0]?.[0] ?? '', bank: '', routing: '', account: '', type: 'checking', street: '', city: '', state: '', zip: '', network: '', address: '', bank_code: '', code: '' }); msg.value = ''; open.value = true }
async function save() {
  busy.value = true; msg.value = ''
  try { await $fetch(mapi, { method: 'POST', body: { action: 'payee_add', ...f } }); open.value = false; await refresh() }
  catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save the payee.' } finally { busy.value = false }
}
async function remove(p: Payee) {
  if (!await askConfirm('Remove ' + p.name + '? Any scheduled payments to them are cancelled.', { ok: 'Remove', danger: true })) return
  await $fetch(mapi, { method: 'POST', body: { action: 'payee_remove', payee_id: p.id } }).catch(() => null); await refresh()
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

    <form v-if="open" class="card add" @submit.prevent="save">
      <div class="ah"><div><b>New payee</b><p class="mut sm">They can be paid once the waiting period ends (usually 48 hours). Adding one needs your authenticator code.</p></div><button type="button" class="x" aria-label="Close" @click="open = false">×</button></div>
      <div class="mth"><button v-for="[k, l, n] in methods" :key="k" type="button" :class="{ on: f.method === k }" @click="f.method = k"><b>{{ l }}</b><span>{{ n }}</span></button></div>
      <div class="g2">
        <label>Name<input v-model="f.name" maxlength="120" :placeholder="f.method === 'ngn' ? 'Filled in from the bank' : 'Cooley LLP'" required></label>
        <label>Email for payment notices (optional)<input v-model="f.email" type="email" maxlength="200" placeholder="billing@example.com"></label>
      </div>
      <template v-if="f.method === 'ach' || f.method === 'wire'">
        <div class="g3"><label>Bank name<input v-model="f.bank" maxlength="80" required></label><label>Routing number<input v-model="f.routing" inputmode="numeric" maxlength="9" required></label><label>Account number<input v-model="f.account" inputmode="numeric" maxlength="17" required></label></div>
        <div class="g4"><label>Their address<input v-model="f.street" maxlength="120" placeholder="Street" required></label><label>City<input v-model="f.city" maxlength="60" required></label><label>State<input v-model="f.state" maxlength="30" required></label><label>ZIP<input v-model="f.zip" maxlength="12" required></label></div>
        <div class="seg"><button type="button" :class="{ on: f.type === 'checking' }" @click="f.type = 'checking'">Checking</button><button type="button" :class="{ on: f.type === 'savings' }" @click="f.type = 'savings'">Savings</button></div>
      </template>
      <template v-else-if="f.method === 'ngn'">
        <div class="g2"><label>Bank<select v-model="f.bank_code" required><option value="">Choose…</option><option v-for="b in banks" :key="b.code" :value="b.code">{{ b.name }}</option></select></label>
          <label>Account number<input v-model="f.account" inputmode="numeric" maxlength="10" required><small v-if="resolved" class="ok">✓ {{ resolved }}</small></label></div>
      </template>
      <template v-else-if="f.method">
        <div :class="us ? '' : 'g2'"><label v-if="!us">Network<select v-model="f.network"><option v-for="n in nets" :key="n.network" :value="n.network">{{ n.network }}</option></select></label>
          <label>{{ f.method.toUpperCase() }} address<input v-model="f.address" maxlength="120" spellcheck="false" placeholder="Paste it from the wallet you're paying" required></label></div>
        <p class="note">Check every character. Money sent to a wrong address can't be recovered.</p>
      </template>
      <div class="foot"><label class="code">Authenticator code<input v-model="f.code" inputmode="numeric" maxlength="8" autocomplete="one-time-code" required></label>
        <p v-if="msg" class="error">{{ msg }}</p>
        <div class="row"><button type="button" class="btn secondary" @click="open = false">Cancel</button><button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save payee' }}</button></div></div>
    </form>

    <EmptyState v-if="data && !data.payees.length && !open" icon="contacts" title="No payees yet" :text="us ? 'Add the people and companies you pay: vendors, contractors, your payroll provider. By ACH, wire or USDC.' : 'Add the people and companies you pay: a Nigerian bank account, or a USDT or USDC address.'" />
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
</style>
