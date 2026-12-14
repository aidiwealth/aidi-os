<script setup lang="ts">
// Staff, on a client's page: how the client qualifies as accredited, what proves it, who checked it and when it is
// due again. What they said at sign-up is shown as given; GPs and admins record the check.
interface Acc { status: string; method: string | null; method_label: string | null; house_min_met: boolean | null; answers: Record<string, unknown>; thresholds: Record<string, number | string | boolean>; attested_at: string | null; evidence: string | null; reviewed_by: string | null; reviewed_at: string | null; reverify_on: string | null; due: boolean; note: string | null }
const props = defineProps<{ id: string; country: 'US' | 'NG'; acc: Acc | null; months: number; canEdit: boolean; bare?: boolean; legacy?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const ST: Record<string, [string, string]> = { verified: ['Verified', 'ok'], self_certified: ['Self-certified, not yet checked', 'wait'], not_met: ['Did not qualify at sign-up', 'no'], rejected: ['Not accredited', 'no'] }
const METHODS: Record<'US' | 'NG', [string, string][]> = {
  US: [['net_worth', 'Net worth'], ['income', 'Income'], ['joint_income', 'Joint income'], ['licence', 'Licensed professional'], ['entity', 'Entity']],
  NG: [['investment_assets', 'Investment assets'], ['professional', 'Investment professional'], ['entity', 'Entity']]
}
const due = () => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + props.months); return d.toISOString().slice(0, 10) }
const open = ref(false), busy = ref(false), msg = ref('')
const f = reactive({ status: 'verified', method: '', evidence: '', reverify_on: '', note: '' })
function edit() { Object.assign(f, { status: props.acc?.status === 'verified' || props.acc?.status === 'rejected' ? props.acc.status : 'verified', method: props.acc?.method && props.acc.method !== 'none' ? props.acc.method : '', evidence: props.acc?.evidence ?? '', reverify_on: props.acc?.reverify_on ?? due(), note: props.acc?.note ?? '' }); open.value = true; msg.value = '' }
async function save() {
  busy.value = true; msg.value = ''
  try { await $fetch('/api/wm/clients/' + props.id, { method: 'POST', body: { action: 'accred', ...f } }); open.value = false; emit('changed') }
  catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.' } finally { busy.value = false }
}
const money = (v: unknown) => new Intl.NumberFormat('en-US', { style: 'currency', currency: props.country === 'US' ? 'USD' : 'NGN', maximumFractionDigits: 0 }).format(Number(v ?? 0))
const day = (s: string | null) => (s ? new Date(s.length === 10 ? s + 'T12:00:00Z' : s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const said = computed(() => {
  const a = props.acc; if (!a?.attested_at && !a?.answers?.method) return ''
  const t = a.thresholds as Record<string, number>
  const what: Record<string, string> = { net_worth: 'Net worth over ' + money(t.assets) + ', not counting their home', income: 'Income over ' + money(t.income) + ' in each of the last two years', joint_income: 'Joint income over ' + money(t.joint) + ' in each of the last two years', licence: 'Holds a Series 7, 65 or 82 licence', investment_assets: 'Investment assets over ' + money(t.assets), professional: 'Investment professional', none: 'None of these' }
  return what[String(a.answers.method)] ?? ''
})
const house = computed(() => { const t = props.acc?.thresholds as Record<string, number> | undefined; return t?.house_min ? 'Plans to invest ' + money(t.house_min) + ' or more with Aidi: ' + (props.acc?.house_min_met ? 'yes' : 'no') : '' })
const checked = computed(() => props.acc?.status === 'verified' || props.acc?.status === 'rejected')
</script>

<template>
  <section :class="bare ? 'ac bare' : 'card ac'">
    <div class="hd">
      <div><template v-if="!bare"><h3>Accreditation</h3><p class="mut sm">How this client qualifies as an accredited investor, and the proof.</p></template></div>
      <button v-if="canEdit && !open" type="button" class="btn secondary sm2" @click="edit">{{ checked ? 'Update the check' : 'Record the check' }}</button>
    </div>
    <div class="sum">
      <div><em>Status</em><b class="st" :class="acc ? ST[acc.status]?.[1] : legacy ? 'ok' : 'none'"><i />{{ acc ? ST[acc.status]?.[0] ?? acc.status : legacy ? 'Confirmed earlier' : 'Not recorded' }}</b></div>
      <div><em>How they qualify</em><b>{{ acc?.method_label && acc.method !== 'none' ? acc.method_label : '—' }}</b></div>
      <div><em>Check again by</em><b :class="{ warn: acc?.due }">{{ acc?.reverify_on ? day(acc.reverify_on) + (acc.due ? ' · due' : '') : '—' }}</b></div>
    </div>
    <p class="mut sm nt">Verified turns on pre-IPO deals for the client, up to their risk level; not accredited turns them off.<template v-if="!acc && legacy"> This client was confirmed before the full check existed, so pre-IPO deals are on. Record the check to keep the proof on file.</template></p>
    <ol v-if="!open" class="tl">
      <li :class="{ done: !!acc?.attested_at }"><span class="dot" /><div><b>Self-certified at sign-up</b>
        <p v-if="acc?.attested_at || said">{{ said }}<template v-if="house"><br>{{ house }}</template></p>
        <p class="mut">{{ acc?.attested_at ? 'Confirmed true on ' + day(acc.attested_at) : acc ? 'Not confirmed' : 'No answers: they joined before the step, or were added by staff.' }}</p></div></li>
      <li :class="{ done: checked }"><span class="dot" /><div><b>{{ acc?.status === 'rejected' ? 'Checked: not accredited' : 'Checked by the team' }}</b>
        <template v-if="checked"><p v-if="acc?.evidence">{{ acc.evidence }}</p><p class="mut">{{ acc?.reviewed_by }} · {{ day(acc?.reviewed_at ?? null) }}<template v-if="acc?.note"> · {{ acc.note }}</template></p></template>
        <p v-else class="mut">Not checked yet. Ask for proof, such as {{ country === 'US' ? 'a letter from their CPA or lawyer, tax returns or bank statements' : 'bank or brokerage statements' }}, then record it here.</p></div></li>
    </ol>
    <form v-else class="fm" @submit.prevent="save">
      <div class="row"><span class="lb">Result</span><div class="seg"><button type="button" :class="{ on: f.status === 'verified' }" @click="f.status = 'verified'">Verified</button><button type="button" :class="{ on: f.status === 'rejected' }" @click="f.status = 'rejected'">Not accredited</button></div></div>
      <div class="row"><span class="lb">How they qualify</span><div class="chips"><button v-for="[k, l] in METHODS[country]" :key="k" type="button" :class="{ on: f.method === k }" @click="f.method = k">{{ l }}</button></div></div>
      <label class="row"><span class="lb">What you checked</span><textarea v-model="f.evidence" rows="2" maxlength="2000" :placeholder="country === 'US' ? 'For example: letter from their CPA dated 3 Dec 2026, in Documents' : 'For example: brokerage and bank statements as of November 2026, in Documents'" /></label>
      <label class="row"><span class="lb">Check again by</span><input v-model="f.reverify_on" type="date" class="dt"></label>
      <label class="row"><span class="lb">Note (optional)</span><input v-model="f.note" maxlength="1000"></label>
      <p v-if="msg" class="error">{{ msg }}</p>
      <div class="act"><button type="button" class="btn secondary" @click="open = false">Cancel</button><button class="btn" :disabled="busy">{{ busy ? 'Saving…' : 'Save the check' }}</button></div>
    </form>
  </section>
</template>

<style scoped>
.ac { display: flex; flex-direction: column; gap: 16px; } .hd { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
h3 { margin: 0; font-size: 15px; font-weight: 600; } .sm { font-size: 12.5px; margin: 3px 0 0; } .sm2 { padding: 7px 12px; font-size: 13px; } .mut { color: var(--c-muted); }
.sum { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border: 1px solid var(--c-rule); }
.sum > div { padding: 12px 16px; display: flex; flex-direction: column; gap: 4px; } .sum > div + div { border-left: 1px solid var(--c-rule); }
.sum em { font-style: normal; font-size: 11.5px; color: var(--c-muted); text-transform: uppercase; letter-spacing: .05em; } .sum b { font-size: 14px; font-weight: 500; }
.st { display: flex; align-items: center; gap: 8px; } .st i { width: 8px; height: 8px; border-radius: 50%; background: #c9cdd3; flex: none; }
.st.ok i { background: #1f8a4c; } .st.wait i { background: #4a86b8; } .st.no i { background: #c2412d; } .warn { color: #a15c00; }
.tl { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.tl li { display: grid; grid-template-columns: 18px 1fr; gap: 12px; position: relative; padding-bottom: 14px; } .tl li:last-child { padding-bottom: 0; }
.tl li:not(:last-child)::before { content: ''; position: absolute; left: 8px; top: 18px; bottom: 0; width: 1px; background: var(--c-rule); }
.dot { width: 17px; height: 17px; border-radius: 50%; border: 1.5px solid #c9cdd3; background: #fff; box-sizing: border-box; margin-top: 1px; }
.dot { display: flex; align-items: center; justify-content: center; font-size: 10px; line-height: 1; color: var(--c-navy); }
.tl li.done .dot { border-color: #9dbfdc; background: #f3f8fc; } .tl li.done .dot::after { content: '✓'; }
.tl b { font-size: 13.5px; font-weight: 500; } .tl p { margin: 3px 0 0; font-size: 13px; line-height: 1.5; }
.fm { display: flex; flex-direction: column; gap: 12px; padding: 16px; background: #fafaf8; border: 1px solid var(--c-rule); }
.row { display: grid; grid-template-columns: 140px 1fr; gap: 12px; align-items: center; } .dt { max-width: 200px; }
.lb { font-size: 12.5px; color: var(--c-muted); }
.seg, .chips { display: flex; flex-wrap: wrap; gap: 6px; } .seg button, .chips button { font: inherit; font-size: 13px; padding: 7px 12px; border: 1px solid var(--c-rule-strong); background: #fff; cursor: pointer; }
.seg button.on, .chips button.on { border-color: #9dbfdc; background: #f3f8fc; color: var(--c-navy); }
input, textarea { font: inherit; font-size: 13.5px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); background: #fff; width: 100%; box-sizing: border-box; }
.act { display: flex; justify-content: flex-end; gap: 8px; } .error { margin: 0; }
@media (max-width: 720px) { .sum { grid-template-columns: 1fr; } .sum > div + div { border-left: 0; border-top: 1px solid var(--c-rule); } .row { grid-template-columns: 1fr; gap: 6px; } }
.bare { padding: 0; border: 0; background: none; } .bare .hd { justify-content: flex-end; } .bare .hd > div:empty { display: none; }
.nt { margin: -4px 0 0; }
</style>
