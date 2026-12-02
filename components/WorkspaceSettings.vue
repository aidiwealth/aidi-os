<script setup lang="ts">
import { localCardCountry, LOCAL_CARD_NOTE } from '~/shared/countries'
useHead({ title: 'Settings' })
interface S { org: { name: string; slug: string; kind: string; status: string; plan: string }; settings: { public_name: string; investor_name: string; thesis: string; notify_emails: string[]; default_vehicle_id: string }
  plan: { name: string; seat_limit: number | null; storage_gb: number | null; ai_runs_month: number | null }; usage: { members: number; storage_bytes: number; ai_runs: number }; pitchUrl: string; pitchFormUrl?: string }
// Fetched together, not one after another (each wait is a round trip to the server).
const [__p544_0, __p544_1, __p544_2] = await Promise.all([
  useFetch<S>('/api/settings'),
  useFetch<{ id: string; name: string; kind: string }[]>('/api/entities'),
  useFetch<{ country?: string; subscription: { plan: string; billing: string; method: string; amount_usd: string; renews: string; status: string } | null; invoices: { id: string; number: string; issue_date: string; due_date: string; amount: string; currency: string; status: string; overdue: boolean; payUrl: string | null }[]; card: { provider: string; brand: string | null; last4: string | null } | null }>('/api/settings/billing')])
const { data, refresh } = __p544_0
const { data: entities } = __p544_1
const { data: billing } = __p544_2
const usd = (v: string | number) => '$' + Number(v).toLocaleString()
const f = reactive({ name: '', public_name: '', investor_name: '', thesis: '', notify: '', default_vehicle_id: '' })
watchEffect(() => { const d = data.value; if (!d) return; Object.assign(f, { name: d.org.name, public_name: d.settings.public_name, investor_name: d.settings.investor_name, thesis: d.settings.thesis, notify: d.settings.notify_emails.join(', '), default_vehicle_id: d.settings.default_vehicle_id }) })
const busy = ref(false); const msg = ref(''); const ok = ref('')
async function save() {
  busy.value = true; msg.value = ''; ok.value = ''
  try {
    await $fetch('/api/settings', { method: 'POST', body: { name: f.name, public_name: f.public_name, investor_name: f.investor_name, thesis: f.thesis, notify_emails: f.notify.split(/[\s,;]+/).filter(Boolean), default_vehicle_id: f.default_vehicle_id } })
    ok.value = 'Saved.'; await refresh(); await refreshNuxtData('me')
  } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.' } finally { busy.value = false }
}
const gb = (b: number) => (b / 1024 ** 3).toFixed(2)
const pct = (v: number, max: number | null) => (max ? Math.min(100, (v / max) * 100) : 0)
const copied = ref(false)
const pf = reactive({ url: '', busy: false, saved: false, msg: '' })
watchEffect(() => { if (data.value && !pf.url && !pf.saved) pf.url = data.value.pitchFormUrl ?? '' })
async function savePf() { pf.busy = true; pf.msg = ''; try { await $fetch('/api/settings/pitch-form', { method: 'POST', body: { url: pf.url } }); pf.saved = true; setTimeout(() => (pf.saved = false), 1500) } catch (e) { pf.msg = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.' } finally { pf.busy = false } }
// Reading receipts with AI (payments and rental expenses), Aidi OS only.
const rai = ref<boolean | null>(null); watchEffect(() => { if (data.value) rai.value = (data.value as { receipt_ai?: boolean | null }).receipt_ai ?? null })
async function toggleRai() { const on = !rai.value; rai.value = on; try { await $fetch('/api/settings/receipt-ai', { method: 'POST', body: { on } }) } catch { rai.value = !on } }
// AI screening: how many screenings one person can run an hour (admins and GPs; everyone else). Aidi OS only.
const sl = reactive({ admin: '', team: '', busy: false, saved: false, msg: '', max: 1000, defaults: { admin: 200, team: 20 }, on: false })
watchEffect(() => { const x = (data.value as { screen_limits?: { admin: number; team: number; max: number; defaults: { admin: number; team: number } } | null } | null)?.screen_limits; if (x && !sl.on) Object.assign(sl, { admin: String(x.admin), team: String(x.team), max: x.max, defaults: x.defaults, on: true }) })
async function saveSl() { sl.busy = true; sl.msg = ''; try { await $fetch('/api/settings/screening-limits', { method: 'POST', body: { admin: Number(sl.admin), team: Number(sl.team) } }); sl.saved = true; setTimeout(() => (sl.saved = false), 1500) } catch (e) { sl.msg = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.' } finally { sl.busy = false } }
async function copy() { if (!data.value) return; await navigator.clipboard.writeText(data.value.pitchUrl); copied.value = true; setTimeout(() => (copied.value = false), 1500) }
</script>

<template>
  <section v-if="data">
    <p class="label">Administration</p>
    <h1>Settings</h1>
    <div class="grid">
      <form class="card frm" @submit.prevent="save">
        <h2>Workspace</h2>
        <label class="label">Name<input v-model="f.name" required maxlength="200"></label>
        <label class="label">Name founders see<input v-model="f.public_name" maxlength="120" :placeholder="f.name"><span class="hint">Shown on pitch receipts and report requests.</span></label>
        <label class="label">Default vehicle for new deals and companies<select v-model="f.default_vehicle_id"><option value="">First fund</option><option v-for="e in entities ?? []" :key="e.id" :value="e.id">{{ e.name }}</option></select></label>
        <label class="label">Who receives pitch, report and reminder emails<input v-model="f.notify" placeholder="partners@yourfirm.com, ops@yourfirm.com"><span class="hint">Comma-separated. Empty means your admins.</span></label>
        <h2 class="mt">Pitch screening</h2>
        <label class="label">Firm name used in screening<input v-model="f.investor_name" maxlength="200" :placeholder="data.org.name"></label>
        <label class="label">Investment thesis<textarea v-model="f.thesis" rows="9" maxlength="6000" placeholder="Stages, sectors, geographies, cheque size, what you look for and what you avoid." /><span class="hint">AI scores pitches against this. Partners decide.</span></label>
        <div class="row"><button class="btn" type="submit" :disabled="busy">Save</button><span v-if="ok" class="ok">{{ ok }}</span><span v-if="msg" class="error">{{ msg }}</span></div>
      </form>
      <div class="col">
        <div v-if="data.org.kind === 'company'" class="card"><CompanyProfile /></div>
        <div v-if="sl.on" class="card">
          <h2>AI screening limit</h2><p class="muted small">Screenings one person can run in an hour, across Screen with AI, re-screens and Screen all. A safety cap against runaway use and cost.</p>
          <form class="slf" @submit.prevent="saveSl">
            <label class="label">Admins and GPs<input v-model="sl.admin" type="number" min="1" :max="sl.max" step="1" required><span class="muted small">Default {{ sl.defaults.admin }}</span></label>
            <label class="label">Team<input v-model="sl.team" type="number" min="1" :max="sl.max" step="1" required><span class="muted small">Default {{ sl.defaults.team }}</span></label>
            <button class="btn" :disabled="sl.busy">{{ sl.saved ? 'Saved' : 'Save' }}</button>
          </form>
          <p v-if="sl.msg" class="error" role="alert">{{ sl.msg }}</p>
        </div>
        <div v-if="rai !== null" class="card">
          <div class="rai"><div><h2>Read receipts with AI</h2><p class="muted small">AI fills amount, date and vendor from attached receipts. Each read is an AI run.</p></div><button type="button" class="switch" role="switch" :aria-checked="rai" aria-label="Read receipts with AI" @click="toggleRai"><span /></button></div>
        </div>
        <div class="card">
          <h2>Plan and usage</h2>
          <p class="plan"><b>{{ data.plan.name }}</b> plan<template v-if="data.org.status === 'trial'"> · trial</template></p>
          <div class="u"><span>Seats</span><b>{{ data.usage.members }}{{ data.plan.seat_limit ? ' of ' + data.plan.seat_limit : '' }}</b><i><s :style="{ width: pct(data.usage.members, data.plan.seat_limit) + '%' }" /></i></div>
          <div class="u"><span>Storage</span><b>{{ gb(data.usage.storage_bytes) }} GB{{ data.plan.storage_gb ? ' of ' + data.plan.storage_gb : '' }}</b><i><s :style="{ width: pct(data.usage.storage_bytes / 1024 ** 3, data.plan.storage_gb) + '%' }" /></i></div>
          <div class="u"><span>AI runs this month</span><b>{{ data.usage.ai_runs }}{{ data.plan.ai_runs_month ? ' of ' + data.plan.ai_runs_month : '' }}</b><i><s :style="{ width: pct(data.usage.ai_runs, data.plan.ai_runs_month) + '%' }" /></i></div>
        </div>
        <div class="card">
          <h2>Billing</h2>
          <p v-if="localCardCountry(billing?.country)" class="lcn">{{ LOCAL_CARD_NOTE }}</p>
          <p v-if="billing?.subscription" class="plan"><b>{{ billing.subscription.plan }}</b> · {{ usd(billing.subscription.amount_usd) }} / {{ billing.subscription.billing === 'annual' ? 'year' : 'month' }} · renews {{ billing.subscription.renews }}</p>
          <EmptyState v-else compact icon="empty" :title="`No subscription on file${data.org.status === 'trial' ? ' yet: you are on a trial' : ''}`" />
          <ul v-if="billing?.invoices.length" class="invs"><li v-for="i in billing.invoices" :key="i.id"><a :href="'/invoice/' + i.id" target="_blank">{{ i.number }}</a><span>{{ new Intl.NumberFormat('en-US', { style: 'currency', currency: i.currency }).format(Number(i.amount)) }} · <b :class="{ red: i.overdue, ok: i.status === 'paid' }">{{ i.overdue ? 'overdue' : i.status === 'sent' ? 'due ' + i.due_date : i.status }}</b><a v-if="i.payUrl" :href="i.payUrl" class="payl">Pay</a></span></li></ul>
          <p v-if="billing?.card" class="muted small">Card on file: {{ billing.card.brand ?? 'card' }} •••• {{ billing.card.last4 }}. Used for renewals.</p>
        </div>
        <div id="vehicles" class="card"><VehicleManager /></div>
        <div class="card">
          <h2>Public pitch form</h2>
          <p class="muted small">The page where founders pitch you. Share this link.</p>
          <div class="link"><input v-model="pf.url" class="pfi" placeholder="https://yourwebsite.com/pitch"><a v-if="pf.url" :href="pf.url" target="_blank" class="btn secondary sm">Open</a><button type="button" class="btn sm" :disabled="pf.busy" @click="savePf">{{ pf.saved ? 'Saved' : 'Save' }}</button></div>
          <p v-if="pf.msg" class="muted small err">{{ pf.msg }}</p>
          <p class="muted small dev">Developers: POST pitches to <code>{{ data.pitchUrl }}</code> <button type="button" class="lnk" @click="copy">{{ copied ? 'Copied' : 'Copy' }}</button>.</p>
          <p class="muted small">Workspace link name: <b>{{ data.org.slug }}</b></p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.grid { display: grid; grid-template-columns: 1.4fr 1fr; gap: 20px; align-items: start; margin-top: 16px; } .col { display: flex; flex-direction: column; gap: 20px; }
h2 { margin-bottom: 12px; } .mt { margin-top: 12px; }
.frm { display: flex; flex-direction: column; gap: 14px; } .frm label { display: flex; flex-direction: column; gap: 6px; }
input, select, textarea { font: inherit; font-size: 14px; letter-spacing: normal; text-transform: none; color: var(--c-ink); padding: 8px 10px; border: 1px solid var(--c-rule-strong); background: #fff; }
textarea { resize: vertical; } .hint { font-size: 12px; color: var(--c-muted); letter-spacing: normal; text-transform: none; }
.row { display: flex; gap: 12px; align-items: center; }
.plan { margin: 0 0 14px; } .plan b { color: var(--c-navy); font-weight: 500; }
.u { display: grid; grid-template-columns: 1fr auto; gap: 4px 10px; margin-bottom: 12px; font-size: 13px; } .u b { font-weight: 500; }
.u i { grid-column: 1 / -1; height: 6px; background: var(--c-paper); display: block; } .u s { display: block; height: 100%; background: var(--c-blue); text-decoration: none; }
.link { display: flex; gap: 8px; align-items: center; margin: 10px 0; } .link code { flex: 1; font-size: 12px; background: var(--c-paper); padding: 8px; overflow-x: auto; white-space: nowrap; }
.btn.sm { padding: 6px 12px; font-size: 13px; }
.invs { list-style: none; padding: 0; margin: 8px 0 0; } .invs li { display: flex; justify-content: space-between; padding: 7px 0; border-bottom: 1px solid var(--c-rule); font-size: 13px; } .invs b { font-weight: 500; } .red { color: var(--c-danger); } .payl { margin-left: 10px; font-weight: 500; }
.muted { color: var(--c-muted); } .small { font-size: 12.5px; margin: 0; } .ok { color: var(--c-ok); } .error { color: var(--c-danger); }
@media (max-width: 1000px) { .grid { grid-template-columns: 1fr; } }
.pfi { flex: 1; min-width: 0; font: inherit; font-size: 14px; padding: 7px 9px; border: 1px solid var(--c-rule-strong); } .dev code { font-size: 11.5px; word-break: break-all; } .lnk { background: none; border: 0; color: var(--c-blue-deep); cursor: pointer; font: inherit; padding: 0; } .err { color: var(--c-danger); }
.lcn { background: #f3f8fc; border-left: 3px solid #5fa8d3; padding: 9px 12px; font-size: 13.5px; color: var(--c-ink-soft); margin: 0 0 10px; }
.slf { display: grid; grid-template-columns: 1fr 1fr auto; gap: 12px; align-items: start; margin-top: 12px; } .slf .btn { margin-top: 22px; } .slf .small { display: block; margin-top: 4px; }
@media (max-width: 560px) { .slf { grid-template-columns: 1fr; } .slf .btn { margin-top: 0; } }
.rai { display: flex; gap: 16px; align-items: flex-start; justify-content: space-between; } .rai h2 { margin: 0 0 4px; } .rai p { margin: 0; }
.switch { flex: none; width: 44px; height: 24px; border: 1px solid var(--c-rule-strong); background: #e7e7e4; position: relative; cursor: pointer; padding: 0; } .switch span { position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; background: #fff; border: 1px solid var(--c-rule-strong); transition: left .15s; }
.switch[aria-checked="true"] { background: var(--c-navy); border-color: var(--c-navy); } .switch[aria-checked="true"] span { left: 22px; border-color: var(--c-navy); }
</style>
