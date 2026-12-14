<script setup lang="ts">
import { PLAN_FEATS } from '~/shared/plans'
import { currencyForCountry, isNigeria } from '~/shared/countries'
const BIZ = useNuxtApp().$biz
// Company settings with a side menu: Company, Notifications, Plan & billing, Team.
interface P { code: string; name: string; description: string; seat_limit: number | null; usd: number | null; ngn: number | null; ai_s?: number | null; ai_w?: number | null; usd_year?: number | null; ngn_year?: number | null }
interface D { reporting_currency?: string; name: string; website: string; country: string; currency: string; entity_type: string; state: string; notify_emails: string[]; plan: string; price?: { list: number; interval: string; free: boolean; override: unknown } | null; billing?: { cycles: 'monthly' | 'annual' | 'both'; annual_discount_pct: number }; cycle?: 'month' | 'year'; status: string; trial_ends_at: string | null; trial_used: boolean; plans: P[]; members: number; types: Record<string, string>; states: string[] }
const { data, refresh } = await useFetch<D>('/api/company/profile', { key: 'company-profile' })
useHead({ title: 'Settings' })
const route = useRoute(); const router = useRouter()
const SECTIONS = [['company', 'Company', 'Name, legal form, country and currency'], ['sharing', 'Branding & sharing', 'Logo, colours, address, watermark, NDA'], ['ai', 'AI usage', 'Session and weekly limits, credits'], ['api', 'Data API', 'Keys to connect your own systems'], ['notifications', 'Notifications', ('Who gets emails from ' + BIZ)], ['plan', 'Plan & billing', 'Plan, wallet and invoices']] as const
const sec = computed(() => (SECTIONS.find(([k]) => k === route.query.s)?.[0] ?? 'company'))
const go = (k: string) => router.replace({ query: { s: k } })
// Plan & billing: the plan, the wallet and Finvry's invoices, each a tab (?b=).
const { canPath } = useModuleAccess()
const BILL = computed(() => ([['plan', 'Plan'], ['wallet', 'Wallet'], ['invoices', 'Invoices']] as const).filter(([k]) => k === 'plan' || canPath(k === 'wallet' ? '/wallet' : '/client/invoices')))
const bill = computed(() => (BILL.value.find(([k]) => k === route.query.b)?.[0] ?? 'plan'))
const goBill = (k: string) => router.replace({ query: { s: 'plan', b: k === 'plan' ? undefined : k } })
const f = reactive({ name: '', website: '', country: '', currency: 'USD', reporting_currency: '', entity_type: '', state: 'Delaware', seed: true })
const ngCo = computed(() => isNigeria(f.country))
watch(() => f.country, (c, old) => { if (old !== undefined && old !== '' && c) { f.currency = currencyForCountry(c); if (!isNigeria(c) && f.entity_type === 'ng_ltd') f.entity_type = '' } })
const emails = ref<string[]>([]); const newEmail = ref('')
watchEffect(() => { const d = data.value; if (d) { Object.assign(f, { name: d.name, website: d.website, country: d.country, currency: d.currency, reporting_currency: d.reporting_currency ?? '', entity_type: d.entity_type, state: d.state || 'Delaware' }); emails.value = [...d.notify_emails] } })
const msg = ref(''); const ok = ref(''); const busy = ref(false)
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.'
async function saveProfile() { busy.value = true; msg.value = ''; ok.value = ''; try { const r = await $fetch<{ added: number }>('/api/company/profile', { method: 'POST', body: { section: 'profile', ...f } }); ok.value = 'Saved.' + (r.added ? ' ' + r.added + ' filing reminder' + (r.added === 1 ? '' : 's') + ' added to Compliance.' : ''); await refresh(); await refreshNuxtData('me') } catch (e) { msg.value = err(e) } finally { busy.value = false } }
function addEmail() { const e = newEmail.value.trim().toLowerCase(); if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !emails.value.includes(e)) emails.value.push(e); newEmail.value = '' }
async function saveEmails() { busy.value = true; msg.value = ''; ok.value = ''; try { await $fetch('/api/company/profile', { method: 'POST', body: { section: 'notifications', notify_emails: emails.value } }); ok.value = 'Saved.'; await refresh() } catch (e) { msg.value = err(e) } finally { busy.value = false } }
// Partner discount: redeem a code from your VC, incubator, accelerator or community.
const { data: pd, refresh: rpd } = await useFetch<{ discount: { pct: number; name: string; until: string | null } | null }>('/api/company/partner', { default: () => ({ discount: null }) })
const pcode = ref(''); const pbusy = ref(false); const pmsg = ref(''); const pok = ref('')
async function redeem() { pbusy.value = true; pmsg.value = ''; pok.value = ''; try { const r = await $fetch<{ partner: string; pct: number; until: string | null }>('/api/company/partner', { method: 'POST', body: { code: pcode.value } }); pok.value = r.pct + '% off your plan from ' + r.partner + (r.until ? ' until ' + r.until : '') + '.'; pcode.value = ''; await rpd() } catch (e) { pmsg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'That code did not work.' } finally { pbusy.value = false } }
async function setCycle(c: 'month' | 'year') { busy.value = true; msg.value = ''; ok.value = ''; try { await $fetch('/api/company/plan', { method: 'POST', body: { plan: data.value!.plan, cycle: c } }); ok.value = c === 'year' ? 'You now pay yearly.' : 'You now pay monthly.'; await refresh() } catch (e) { msg.value = err(e) } finally { busy.value = false } }
async function choose(code: string) { busy.value = true; msg.value = ''; ok.value = ''; try { await $fetch('/api/company/plan', { method: 'POST', body: { plan: code } }); ok.value = 'Plan updated.'; await refresh(); await refreshNuxtData('me') } catch (e) { msg.value = err(e) } finally { busy.value = false } }
const ngn = computed(() => data.value?.currency === 'NGN')
const currentPlan = computed(() => { const d = data.value; return d ? (d.plans.find((p) => p.code === d.plan)?.name ?? d.plan) : '' })
const price = (p: P) => { const v = ngn.value ? p.ngn : p.usd; return v == null ? 'Contact us' : v === 0 ? 'Free' : (ngn.value ? '₦' : '$') + v.toLocaleString('en-US') }
const FEAT = PLAN_FEATS
const ORD = ['company_free', 'company_startup', 'company_medium', 'company_scale']
</script>
<template>
  <section v-if="data" class="cs">
    <h1>Settings</h1>
    <div class="lay">
      <nav class="side"><button v-for="[k, l, d] in SECTIONS" :key="k" type="button" :class="{ on: sec === k }" @click="go(k)"><b>{{ l }}</b><span>{{ d }}</span></button></nav>
      <div class="main">
        <p v-if="ok" class="ok">{{ ok }}</p><p v-if="msg" class="error">{{ msg }}</p>
        <template v-if="sec === 'company'"><form class="card frm" @submit.prevent="saveProfile">
          <h2>Company</h2>
          <label class="label wide">Company name<input v-model="f.name" required maxlength="200"></label>
          <label class="label wide">Website<input v-model="f.website" maxlength="300" placeholder="https://"></label>
          <label class="label">Country<CountrySelect v-model="f.country" required /></label>
          <label class="label">Billing currency<select v-model="f.currency" disabled><option value="USD">US dollar (USD)</option><option value="NGN">Nigerian naira (NGN)</option></select><span class="hint">Set by your country.</span></label>
          <label class="label">Reporting currency<select v-model="f.reporting_currency"><option value="">Same as my figures</option><option v-for="c in ['USD', 'NGN', 'GBP', 'EUR', 'CAD', 'KES', 'GHS', 'ZAR', 'EGP', 'RWF', 'AED']" :key="c" :value="c">{{ c }}</option></select><span class="hint">Figures shown in this currency at the daily rate.</span></label>
          <label class="label">Legal form<select v-model="f.entity_type"><option value="">Not set</option><option v-for="(l, k) in data.types" v-show="k !== 'ng_ltd' || ngCo" :key="k" :value="k">{{ l }}</option></select></label>
          <label v-if="f.entity_type === 'us_llc' || f.entity_type === 'us_corp'" class="label">State of formation<select v-model="f.state"><option v-for="s in data.states" :key="s">{{ s }}</option></select></label>
          <label v-if="f.entity_type && f.entity_type !== 'other'" class="chk wide"><input v-model="f.seed" type="checkbox"> Add standard filing reminders to Compliance</label>
          <div class="wide"><button class="btn" type="submit" :disabled="busy">Save changes</button></div>
        </form></template>
        <div v-else-if="sec === 'sharing'"><SharingSettings /></div>
        <div v-else-if="sec === 'ai'"><AiUsage /></div>
        <div v-else-if="sec === 'api'"><ApiKeys /></div>
        <div v-else-if="sec === 'notifications'" class="card frm">
          <h2>Notifications</h2>
          <p class="muted wide">Where {{ $biz }} sends emails. Leave empty to email your admins.</p>
          <div class="wide chips"><span v-for="(e, i) in emails" :key="e" class="chip">{{ e }}<button type="button" aria-label="Remove" @click="emails.splice(i, 1)">×</button></span><span v-if="!emails.length" class="muted">Your admins</span></div>
          <div class="wide add"><input v-model="newEmail" type="email" placeholder="name@company.com" @keydown.enter.prevent="addEmail"><button type="button" class="btn secondary" @click="addEmail">Add</button></div>
          <div class="wide"><button class="btn" type="button" :disabled="busy" @click="saveEmails">Save</button></div>
        </div>
        <div v-else-if="sec === 'plan' && bill !== 'plan'">
          <nav v-if="BILL.length > 1" class="btabs"><button v-for="[k, l] in BILL" :key="k" type="button" :class="{ on: bill === k }" @click="goBill(k)">{{ l }}</button></nav>
          <WalletPanel v-if="bill === 'wallet'" bare /><InvoicesPanel v-else bare />
        </div>
        <div v-else-if="sec === 'plan'">
          <nav v-if="BILL.length > 1" class="btabs"><button v-for="[k, l] in BILL" :key="k" type="button" :class="{ on: bill === k }" @click="goBill(k)">{{ l }}</button></nav>
          <StorageCard class="stor" />
          <div class="card cur"><div><span class="muted">Current plan</span><h2>{{ currentPlan }}</h2><span v-if="data.status === 'trial'" class="trial">Free trial{{ data.trial_ends_at ? ' until ' + new Date(data.trial_ends_at + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : '' }}</span></div><div class="pay"><span class="muted">{{ data.price?.free ? 'Free of charge' : data.price ? 'You pay ' + (ngn ? '₦' : '$') + data.price.list.toLocaleString('en-US', { maximumFractionDigits: 2 }) + (data.price.interval === 'month' ? ' a month' : ' a year') + (data.price.override ? ' (your own price)' : '') : '' }} · {{ data.members }} member{{ data.members === 1 ? '' : 's' }}</span>
            <div v-if="data.billing?.cycles === 'both' && !data.price?.override && !data.price?.free" class="cyc"><button type="button" :class="{ on: data.cycle !== 'year' }" :disabled="busy" @click="setCycle('month')">Pay monthly</button><button type="button" :class="{ on: data.cycle === 'year' }" :disabled="busy" @click="setCycle('year')">Pay yearly{{ data.billing.annual_discount_pct ? ' · save ' + data.billing.annual_discount_pct + '%' : '' }}</button></div></div></div>
          <div class="card pcard"><div class="pch"><b>Partner discount</b><span v-if="pd?.discount" class="pon">{{ pd.discount.pct }}% off · {{ pd.discount.name }}{{ pd.discount.until ? ' · until ' + pd.discount.until : '' }}</span></div>
            <p class="muted">Enter a code from a <a href="/partners" target="_blank">partner</a>.</p>
            <form class="prow" @submit.prevent="redeem"><input v-model="pcode" maxlength="40" placeholder="Partner code" aria-label="Partner code"><button class="btn secondary" :disabled="pbusy || pcode.trim().length < 4">{{ pbusy ? 'Applying…' : 'Apply code' }}</button></form>
            <p v-if="pok" class="ok">{{ pok }}</p><p v-if="pmsg" class="error">{{ pmsg }}</p></div>
          <div class="plans"><div v-for="p in data.plans" :key="p.code" class="card pl" :class="{ on: p.code === data.plan }"><b>{{ p.name }}</b><span class="pr">{{ price(p) }}<em v-if="(ngn ? p.ngn : p.usd)"> / month</em></span><small v-if="data.cycle === 'year' && (ngn ? p.ngn_year : p.usd_year)" class="yr">{{ (ngn ? '₦' : '$') + (ngn ? p.ngn_year : p.usd_year)!.toLocaleString('en-US', { maximumFractionDigits: 2 }) }} billed yearly</small>
            <ul><li v-for="x in FEAT[p.code] ?? []" :key="x">{{ x }}</li><li v-if="p.ai_w">AI: {{ Math.round((p.ai_w ?? 0) / 1000) }}K tokens a week</li></ul>
            <button v-if="p.code !== data.plan" type="button" class="btn" :disabled="busy" @click="choose(p.code)">{{ !data.trial_used && (ngn ? p.ngn : p.usd) ? 'Start 14-day free trial' : (ORD.indexOf(p.code) > ORD.indexOf(data.plan) ? 'Upgrade to ' : 'Downgrade to ') + p.name }}</button><span v-else class="curb">Your plan</span></div></div>
          <p class="muted">Paid plans are paid from your wallet, or your card on file when the wallet is short. An upgrade charges the difference for the rest of the period; a downgrade takes effect straight away.</p>
        </div>
        <div v-else class="card frm"><h2>Team</h2><p class="muted wide">{{ data.members }} member{{ data.members === 1 ? '' : 's' }}.</p><div class="wide"><NuxtLink to="/team" class="btn">Manage team</NuxtLink></div></div>
      </div>
    </div>
  </section>
</template>
<style scoped>
.cs h1 { margin: 0 0 16px; } .lay { display: grid; grid-template-columns: 250px 1fr; gap: 20px; align-items: start; }
.side { display: flex; flex-direction: column; background: #fff; border: 1px solid var(--c-rule); } .side button { text-align: left; background: none; border: 0; border-left: 3px solid transparent; padding: 12px 16px; font: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 2px; border-bottom: 1px solid var(--c-rule); }
.side button:last-child { border-bottom: 0; } .side b { font-weight: 600; font-size: 14px; color: var(--c-ink); } .side span { font-size: 12px; color: var(--c-muted); } .side button.on { border-left-color: var(--c-navy); background: var(--c-paper-2); } .side button.on b { color: var(--c-navy); }
.main { min-width: 0; max-width: 1000px; } .frm { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; } .frm h2 { grid-column: 1 / -1; margin: 0; } .wide { grid-column: 1 / -1; } label.label { display: flex; flex-direction: column; gap: 6px; }
input, select { font: inherit; font-size: 14px; padding: 9px 10px; border: 1px solid var(--c-rule-strong); background: #fff; color: var(--c-ink); } .chk { display: flex; gap: 8px; align-items: center; font-size: 14px; } .chk input { width: auto; }
.chips { display: flex; gap: 6px; flex-wrap: wrap; } .chip { display: inline-flex; align-items: center; gap: 6px; background: var(--c-signal-soft); color: var(--c-blue-deep); padding: 5px 4px 5px 10px; font-size: 13px; } .chip button { background: none; border: 0; font-size: 16px; cursor: pointer; color: var(--c-blue-deep); padding: 0 4px; }
.add { display: flex; gap: 8px; } .add input { flex: 1; } .cur { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; } .cur h2 { margin: 2px 0; } .pay { display: flex; flex-direction: column; align-items: flex-end; gap: 0; } .yr { display: block; font-size: 12.5px; color: var(--c-muted); margin-top: -4px; } .trial { font-size: 13px; color: var(--c-blue-deep); }
.plans { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 10px; } .pl { display: flex; flex-direction: column; gap: 8px; } .pl.on { border-color: var(--c-navy); box-shadow: inset 0 0 0 1px var(--c-navy); } .pl b { font-family: var(--font-heading); font-weight: 500; font-size: 24px; color: var(--c-navy); }
.pr { font-size: 22px; font-weight: 600; } .pr em { font-style: normal; font-size: 13px; color: var(--c-muted); font-weight: 400; } .pl ul { margin: 0; padding-left: 18px; font-size: 13px; color: var(--c-ink-soft); flex: 1; } .pl li { margin-bottom: 4px; } .curb { font-size: 13px; color: var(--c-ok); font-weight: 500; }
.muted { color: var(--c-muted); font-size: 13px; margin: 0; } .ok { color: var(--c-ok); } .error { color: var(--c-danger); } .btn { text-decoration: none; }
@media (max-width: 900px) { .lay { grid-template-columns: 1fr; } .plans, .frm { grid-template-columns: 1fr; } }
.pcard { display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px; } .pch { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; } .pon { font-size: 12.5px; font-weight: 600; padding: 3px 10px; background: #e8f0f8; color: #235278; } .pcard .muted { margin: 0; font-size: 13.5px; } .pcard a { color: var(--c-blue-deep); } .prow { display: flex; gap: 8px; max-width: 460px; } .prow input { flex: 1; font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); text-transform: uppercase; }
.lgo { margin-bottom: 12px; }
.stor { margin: 0 0 12px; }
.cyc { display: flex; border: 1px solid var(--c-rule-strong); width: fit-content; margin-top: 10px; } .cyc button { font: inherit; font-size: 13px; padding: 6px 12px; background: #fff; border: 0; cursor: pointer; color: var(--c-ink-soft); } .cyc button + button { border-left: 1px solid var(--c-rule-strong); } .cyc button.on { background: var(--c-navy); color: #fff; }
.btabs { display: flex; gap: 2px; border-bottom: 1px solid var(--c-rule); margin: 0 0 16px; } .btabs button { background: none; border: 0; border-bottom: 2px solid transparent; padding: 9px 14px; font: inherit; font-size: 14px; color: var(--c-muted); cursor: pointer; margin-bottom: -1px; } .btabs button.on { color: var(--c-ink); border-bottom-color: var(--c-navy); font-weight: 500; }
</style>
