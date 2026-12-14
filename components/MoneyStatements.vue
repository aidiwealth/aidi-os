<script setup lang="ts">
// Money → Statements: a card per month (closing balance, in and out, downloads), any date range as PDF, CSV or
// QuickBooks, the account letter, tax forms, and monthly statements emailed to the company's accountant.
// Aidi Business uses /api/money; an Aidi client's own Money pages use /api/w/money (AidiMoney provides it).
const mapi = inject<string>('moneyApi', '/api/money')
interface Month { month: string; open: number; in: number; out: number; close: number; current: boolean }
const props = defineProps<{ isAdmin: boolean; statementsTo: string }>()
const emit = defineEmits<{ saved: [] }>()
const year = ref(new Date().getUTCFullYear())
const { data } = await useFetch<{ year: number; months: Month[]; years: number[] }>(mapi + '/statements', { key: 'biz-statements' + mapi, query: { year }, watch: [year] })
const money = (v: number) => (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const label = (m: string) => new Date(m + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
const last = (m: string) => { const d = new Date(m + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10) }
const href = (format: string, from: string, to: string) => mapi + '/export?format=' + format + '&from=' + from + '&to=' + to
const bars = (m: Month) => { const top = Math.max(1, m.in, m.out); return [{ h: (m.in / top) * 100, o: false }, { h: (m.out / top) * 100, o: true }] }
const r = reactive({ from: new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) })
const mail = ref(props.statementsTo), busy = ref(false), msg = ref('')
async function saveMail() {
  busy.value = true; msg.value = ''
  try { await $fetch(mapi, { method: 'POST', body: { action: 'money_settings', statements_to: mail.value } }); msg.value = mail.value ? 'Saved. Statements go out on the 2nd of each month.' : 'Turned off.'; emit('saved') }
  catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.' } finally { busy.value = false }
}
</script>

<template>
  <div class="mst">
    <div class="tb"><div class="flt"><button v-for="y in (data?.years?.length ? data.years : [year])" :key="y" type="button" :class="{ on: year === y }" @click="year = y">{{ y }}</button></div></div>
    <div v-if="data?.months.length" class="mo">
      <div v-for="m in data.months" :key="m.month" class="card mc">
        <div class="m">{{ label(m.month) }} <span v-if="m.current" class="xs mut">So far</span></div>
        <span class="xs mut">Closing balance</span><div class="v">{{ money(m.close) }}</div>
        <div class="io"><span>In <b class="in">{{ money(m.in) }}</b></span><span>Out <b>{{ money(m.out) }}</b></span></div>
        <div class="bars" aria-hidden="true"><i v-for="(b, k) in bars(m)" :key="k" :class="{ o: b.o }" :style="{ width: b.h + '%' }" /></div>
        <div class="dl"><a :href="href('pdf', m.month + '-01', m.current ? new Date().toISOString().slice(0, 10) : last(m.month))" target="_blank">{{ m.current ? 'Preview' : 'PDF' }}</a><a :href="href('csv', m.month + '-01', last(m.month))">CSV</a><a :href="href('qbo', m.month + '-01', last(m.month))">QuickBooks</a></div>
      </div>
    </div>
    <EmptyState v-else-if="data" icon="documents" title="No statements yet" text="Your first statement appears at the end of the month your account opens." :ghost="false" />
    <div class="g3">
      <div class="card py"><b>Export a date range</b><span class="sm mut">Any period, for your accountant or your books.</span>
        <div class="two"><input v-model="r.from" type="date" aria-label="From"><input v-model="r.to" type="date" aria-label="To"></div>
        <div class="dl"><a :href="href('pdf', r.from, r.to)" target="_blank">PDF</a><a :href="href('csv', r.from, r.to)">CSV</a><a :href="href('qbo', r.from, r.to)">QuickBooks</a></div></div>
      <div class="card py"><b>Account letter</b><span class="sm mut">Proof of your account and its details, for customers, landlords or auditors. It doesn't show your balance.</span><a class="lk" :href="href('letter', r.from, r.to)" target="_blank">Download →</a></div>
      <div class="card py"><b>Send to your accountant</b><span class="sm mut">We email last month's statement on the 2nd of each month.</span>
        <template v-if="isAdmin"><div class="two"><input v-model="mail" type="email" placeholder="accountant@firm.com" aria-label="Accountant's email"><button type="button" class="btn secondary" :disabled="busy" @click="saveMail">Save</button></div><span v-if="msg" class="sm mut">{{ msg }}</span></template>
        <span v-else class="sm">{{ statementsTo || 'Not set up. An admin can add an email.' }}</span></div>
    </div>
    <p class="xs mut">Tax forms (for example a 1099-INT for interest) appear here in January when there is one.</p>
  </div>
</template>

<style scoped>
.mst { display: flex; flex-direction: column; gap: 14px; } .xs { font-size: 11.5px; } .sm { font-size: 12.5px; } .mut { color: var(--c-muted); }
.flt { display: flex; gap: 6px; } .flt button { font: inherit; font-size: 12.5px; padding: 6px 11px; border: 1px solid var(--c-rule); background: #fff; color: var(--c-ink-soft); cursor: pointer; } .flt button.on { border-color: #9dbfdc; background: #f3f8fc; color: var(--c-navy); }
.mo { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.mc { padding: 16px 18px; display: flex; flex-direction: column; gap: 3px; } .m { font-weight: 500; margin-bottom: 6px; } .v { font-family: var(--font-serif, Georgia, serif); font-size: 20px; color: var(--c-navy); }
.io { display: flex; gap: 14px; font-size: 12px; color: var(--c-muted); margin-top: 8px; } .io b { font-weight: 500; color: var(--c-ink); } .io b.in { color: #17663a; }
.bars { display: flex; flex-direction: column; gap: 3px; margin-top: 8px; } .bars i { height: 5px; background: #dbe7f1; min-width: 2px; } .bars i.o { background: #d5d8dc; }
.dl { display: flex; gap: 12px; margin-top: 10px; font-size: 12.5px; } .dl a, .lk { color: var(--c-blue-deep); text-decoration: none; font-size: 12.5px; }
.g3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.py { padding: 16px 18px; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; } .py b { font-weight: 500; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%; } .two input { font: inherit; font-size: 13px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); background: #fff; min-width: 0; }
@media (max-width: 960px) { .mo, .g3 { grid-template-columns: 1fr 1fr; } }
@media (max-width: 600px) { .mo, .g3 { grid-template-columns: 1fr; } }
</style>
