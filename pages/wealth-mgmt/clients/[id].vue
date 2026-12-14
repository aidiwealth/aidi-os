<script setup lang="ts">
import { ASSET_TYPES } from '~/shared/wm-assets'
// One wealth client: a status strip (status, identity, accreditation, money provider, risk), then tabs: summary, plan,
// holdings, accounts, statements, documents, household, billing, calculator, compliance (accreditation, identity,
// money provider, account type) and settings (contact, risk level, asset types).
const id = useRoute().params.id as string
const { data: meRoles } = useFetch<{ roles: string[] }>('/api/auth/me', { key: 'wm-client-me', server: false })
const { data, refresh } = await useFetch<Record<string, any>>('/api/wm/clients/' + id)
useHead({ title: () => (data.value?.client?.name ?? 'Wealth client') })
const tab = ref('summary'); const det = ref(false)
const KIND: Record<string, string> = { individual: 'Individual', family: 'Family', business: 'Business' }
const TABS: [string, string][] = [['summary', 'Summary'], ['plan', 'Financial plan'], ['holdings', 'Holdings'], ['accounts', 'Accounts'], ['statements', 'Statements'], ['docs', 'Documents'], ['household', 'Household'], ['fees', 'Billing'], ['calculator', 'Calculator'], ['compliance', 'Compliance'], ['settings', 'Settings']]
// The line under the name, and the status strip: where things stand, each opening its tab.
const PROV: Record<string, string> = { bitgo: 'BitGo', bridge: 'Bridge', busha: 'Busha', nomba: 'Nomba' }
const RISK_L: Record<string, string> = { very_low: 'Very low', low: 'Low', medium: 'Medium', growth: 'Growth', high: 'High', very_high: 'Very high' }
const shortName = computed(() => data.value?.client.kind === 'individual' ? (data.value?.client.contact_name || data.value?.client.name) : 'the ' + (data.value?.client.kind === 'business' ? 'company' : 'family'))
const subline = computed(() => { const c = data.value?.client; if (!c) return ''; return [KIND[c.kind] ?? c.kind, c.country === 'US' ? 'United States' : 'Nigeria', c.house ? 'The family\'s own account' : MODEL[c.model] + (c.entity ? ' · ' + c.entity : ''), 'Client since ' + new Date(c.created_at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })].join(' · ') })
const strip = computed(() => {
  const d = data.value; if (!d) return []
  const c = d.client, a = d.accreditation, fit = d.summary?.risk, day = (s: string) => new Date(s.length === 10 ? s + 'T12:00:00Z' : s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  const st = String(c.status), prov = c.provider_override ?? d.money_providers?.[c.country]
  const ST_A: Record<string, string> = { verified: 'Verified', self_certified: 'Self-certified', not_met: 'Did not qualify', rejected: 'Not accredited' }
  return [
    { k: 'Status', tab: 'summary', v: st.charAt(0).toUpperCase() + st.slice(1), dot: st === 'active' ? 'ok' : 'w', n: c.user_id ? 'Portal invitation accepted' : 'Not invited to the portal yet' },
    { k: 'Identity', tab: 'compliance', v: c.kyc_status === 'verified' ? 'Verified' : c.kyc_status === 'failed' ? 'Not passed' : 'Not finished', dot: c.kyc_status === 'verified' ? 'ok' : c.kyc_status === 'failed' ? 'no' : 'w', n: c.kyc_status === 'verified' ? 'Checks complete' : 'Open to see what is missing' },
    ...(c.finvry_org_id ? [] : [{ k: 'Accreditation', tab: 'compliance', v: a ? (ST_A[a.status] ?? a.status) + (a.method_label && a.method !== 'none' ? ' · ' + a.method_label.toLowerCase() : '') : 'Not recorded', dot: !a ? 'w' : a.status === 'verified' ? 'ok' : a.status === 'self_certified' ? 'b' : 'no', n: a?.reverify_on ? (a.due ? 'Due again since ' : 'Check again by ') + day(a.reverify_on) : 'Record the check' }]),
    { k: 'Money held by', tab: 'compliance', v: PROV[prov] ?? '—', dot: 'b', n: (c.provider_override ? 'Moved from the default' : (c.country === 'US' ? 'US' : 'Nigeria') + ' default') + (c.country === 'US' ? ' · in their name' : '') },
    { k: 'Risk level', tab: 'settings', v: c.risk_profile ? (RISK_L[c.risk_profile] ?? fit?.label ?? c.risk_profile) : 'Not set', dot: !c.risk_profile ? 'w' : fit && !fit.ok ? 'w' : 'ok', n: c.risk_profile && fit?.max_high_pct != null ? 'High-risk ' + fit.high_pct + '% · limit ' + fit.max_high_pct + '%' : 'Set it in Settings' }
  ]
})
const MODEL: Record<string, string> = { managed: 'Managed', advisor: 'Adviser-connected', self_directed: 'Self-directed' }
const money = (v: number | string | null, c: string) => (v == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(Number(v)))
const msg = ref(''); const ok = ref('')
async function act(action: string, extra: Record<string, unknown> = {}) { msg.value = ''; ok.value = ''; try { const r = await $fetch<Record<string, any>>('/api/wm/clients/' + id, { method: 'POST', body: { action, ...extra } }); await refresh(); return r } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.' } }
const ed = reactive<Record<string, any>>({}); watchEffect(() => { if (data.value) Object.assign(ed, { country: data.value.client.country, entity_id: data.value.client.entity_id ?? '', name: data.value.client.name, kind: data.value.client.kind, model: data.value.client.model, status: data.value.client.status, tag: data.value.client.tag ?? '', contact_name: data.value.client.contact_name ?? '', email: data.value.client.email ?? '', phone: data.value.client.phone ?? '', notes: data.value.client.notes ?? '' }) })
// Reset the onboarding conversation so the client starts over (answers, read figures, identity numbers and the files
// uploaded while onboarding are removed).
const canReset = computed(() => { const o = data.value?.onboarding; return !!o && (o.status === 'in_progress' || (o.status === 'submitted' && o.account_status !== 'opened')) })
async function resetOnb() {
  const o = data.value?.onboarding; if (!o) return
  if (!await askConfirm('Reset ' + (data.value?.client.name ?? 'this client') + '\'s onboarding? Their answers, the figures read from their files, any identity numbers and the files they uploaded while onboarding are removed, and they start again from the first question.')) return
  msg.value = ''; ok.value = ''
  try { await $fetch('/api/wm/onboarding/' + o.id, { method: 'POST', body: { action: 'restart' } }); await refresh(); ok.value = 'Onboarding reset: the client starts again from the first question.' } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not reset.' }
}
async function toggleAsset(key: string, on: boolean) {
  const cur = new Set<string>(data.value?.client.assets_off ?? []); if (on) cur.delete(key); else cur.add(key)
  await act('assets_off', { off: [...cur] }); ok.value = on ? 'Switched on for this client.' : 'Switched off for this client.'
}
const hf = reactive({ open: false, edit: null as Record<string, any> | null })
const ac = reactive({ open: false, account_id: '', institution: '', kind: 'brokerage', name: '', currency: 'USD', balance: '' as string | number, cash_part: '' as string | number, as_of: new Date().toISOString().slice(0, 10), managed_by: '' })
function editAcc(a?: Record<string, any>) { Object.assign(ac, { open: true, account_id: '', institution: '', kind: 'brokerage', name: '', currency: 'USD', balance: '', cash_part: '', as_of: new Date().toISOString().slice(0, 10), managed_by: '' }, a ? { ...a, account_id: a.id, name: a.name ?? '', cash_part: a.cash_part ?? '', managed_by: a.managed_by ?? '' } : {}) }
async function saveAcc() { await act('account', { ...ac }); ac.open = false }
const mb = reactive({ name: '', relationship: '', email: '' }); const link = ref('')
async function newLink() { const r = await act('view_link'); if (r?.url) { link.value = r.url; try { await navigator.clipboard.writeText(r.url) } catch { /* ignore */ } } }
const lf = reactive({ firm_id: '', adviser_name: '', started_on: '' })
async function delClient() { if (!await askConfirm('Delete this wealth client? Their holdings stay in Investments & AUM, unlinked.')) return; await act('delete'); if (!msg.value) await navigateTo('/wealth-mgmt?t=clients') }
const fee = reactive({ kind: 'subscription', period: '', amount: '' as string | number, note: '' })
async function feeAct(fid: string, action: string) { msg.value = ''; try { await $fetch('/api/wm/fees/' + fid, { method: 'POST', body: { action, method: 'transfer' } }); await refresh(); ok.value = action === 'paid' ? 'Marked paid: booked and receipt emailed.' : 'Invoice emailed.' } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.' } }
const { data: firms } = await useFetch<{ firms: { id: string; name: string }[] }>('/api/wm/overview', { key: 'wm-firms', transform: (d: any) => ({ firms: d.firms }) })
// What could be put towards a goal today: holdings and cash, not private stakes, secondaries or property.
const liquidStart = computed(() => { const sm = (data.value as Record<string, any> | null)?.summary; const t = sm?.totals ?? {}; const off = ((sm?.by_class ?? []) as { label: string; value: number }[]).filter((x) => ['Private', 'Secondaries', 'Real estate'].includes(x.label)).reduce((a, x) => a + x.value, 0); return Math.max(0, (Number(t.invested) || 0) + (Number(t.cash) || 0) - off) })
</script>
<template>
  <section v-if="data">
    <NuxtLink to="/wealth-mgmt?t=clients" class="back">← Wealth clients</NuxtLink>
    <div class="hd"><div><h1>{{ data.client.name }}</h1><p class="subl">{{ subline }}</p></div>
      <div class="acts"><button v-if="canReset" class="btn secondary" @click="resetOnb">Reset onboarding</button><NuxtLink class="btn secondary" :to="'/w?client=' + id">Preview portal</NuxtLink><button class="btn secondary" @click="det = true">Edit details</button><button class="btn" @click="act('invite').then(() => ok = 'Portal invitation sent.')">{{ data.client.user_id ? 'Resend portal invite' : 'Invite to portal' }}</button></div></div>
    <p v-if="msg" class="error">{{ msg }}</p><p v-if="ok" class="okm">{{ ok }}</p>
    <div class="strip">
      <button v-for="x in strip" :key="x.k" type="button" @click="tab = x.tab"><span class="cap">{{ x.k }}</span><b><i :class="x.dot" />{{ x.v }}</b><em>{{ x.n }}</em></button>
    </div>
    <nav class="sub"><button v-for="[k, l] in TABS" :key="k" :class="{ on: tab === k }" @click="tab = k">{{ l }}</button></nav>
    <ClientSummaryStaff v-if="tab === 'summary'" :d="data" :id="id" @tab="(t) => tab = t" @refresh="refresh()" />

    <FinancialPlan v-else-if="tab === 'plan'" :api="'/api/wm/clients/' + id + '/plan'" />
    <WealthCalculator v-else-if="tab === 'calculator'" :start="liquidStart" :mine="false" :risk="data.client?.risk_profile" />
    <WmStatements v-else-if="tab === 'statements'" :client-id="id" />
    <WmDocs v-else-if="tab === 'docs'" :client-id="id" />
    <template v-else-if="tab === 'holdings'"><ClientHoldings :s="data.summary" staff @add="hf.open = true; hf.edit = null" @edit="(h) => { hf.open = true; hf.edit = { ...h, cost: h.cost != null ? Number(h.cost) : '', current_value: h.current_value != null ? Number(h.current_value) : '' } }" />
      <AppModal :open="hf.open" :title="hf.edit ? 'Edit holding' : 'Add a holding'" wide @close="hf.open = false"><HoldingForm :key="hf.edit?.id ?? 'new'" :client-id="id" :edit="hf.edit" @saved="hf.open = false; refresh()" @close="hf.open = false" /></AppModal></template>
    <template v-else-if="tab === 'accounts'"><ClientAccounts :s="data.summary" :markets="data.markets" :onboarding="data.onboarding" staff :invest-api="'/api/wm/clients/' + id + '/invest'" :client-id="id" @invite="act('invite').then(() => ok = 'Portal invitation sent.')" @add-account="(inst) => { editAcc(); ac.institution = inst }" @edit-account="editAcc" @refresh="refresh()" />
      <AppModal :open="ac.open" :title="ac.account_id ? 'Edit account' : 'Add an account'" wide @close="ac.open = false"><div class="fm"><div class="g3"><label>Institution<input v-model="ac.institution" placeholder="Robinhood, Busha, Cowrywise…"></label><label>Type<select v-model="ac.kind"><option value="brokerage">Brokerage</option><option value="crypto">Crypto</option><option value="savings">Savings</option><option value="bank">Bank</option><option value="retirement">Retirement</option><option value="other">Other</option></select></label><label>Account name<input v-model="ac.name"></label>
          <label>Currency<select v-model="ac.currency"><option>USD</option><option>NGN</option></select></label><label>Balance<input v-model="ac.balance" type="number" min="0"></label><label>As of<input v-model="ac.as_of" type="date"></label><label>Managed by (adviser)<input v-model="ac.managed_by"></label></div></div>
        <template #foot><button v-if="ac.account_id" class="btn secondary danger" @click="act('account', { account_id: ac.account_id, delete: true }).then(() => ac.open = false)">Remove</button><button class="btn secondary" @click="ac.open = false">Cancel</button><button class="btn" :disabled="!ac.institution" @click="saveAcc">Save</button></template></AppModal></template>
    <template v-else-if="tab === 'household'"><div class="card"><h3>Family members</h3><p class="mut">Family members don't get a login. They view the household through a link, giving their name and email; the client is emailed each time.</p>
        <div v-for="m in data.members" :key="m.id" class="rw"><span><b>{{ m.name }}</b> {{ m.relationship ? '· ' + m.relationship : '' }} {{ m.email ? '· ' + m.email : '' }}</span><button class="lk red" @click="act('remove_member', { member_id: m.id })">Remove</button></div>
        <div class="g3 add"><input v-model="mb.name" placeholder="Name"><input v-model="mb.relationship" placeholder="Relationship"><input v-model="mb.email" placeholder="Email"></div><button class="btn secondary sm" :disabled="!mb.name" @click="act('add_member', { ...mb }).then(() => Object.assign(mb, { name: '', relationship: '', email: '' }))">Add member</button>
        <div class="lnk"><button class="btn sm" @click="newLink">{{ data.has_link ? 'Make a new family link' : 'Create family link' }}</button><button v-if="data.has_link" class="lk red" @click="act('revoke_link')">Turn off link</button><span v-if="link" class="mut">Copied: {{ link }}</span></div></div>
      <div class="card"><h3>Who viewed</h3><div v-for="(v, i) in data.views" :key="i" class="rw"><span>{{ v.name }} · {{ v.email }}</span><em>{{ new Date(v.viewed_at).toLocaleString('en-GB') }}</em></div><p v-if="!data.views.length" class="mut">No views yet.</p></div></template>
    <section v-else-if="tab === 'compliance'" class="card stk">
      <div v-if="!data.client.finvry_org_id" class="sec"><div><h3>Accreditation</h3><p class="mut">How {{ shortName }} qualifies as an accredited investor, and the proof.</p></div><AccreditationCard :id="id" :country="data.client.country" :acc="data.accreditation" :months="data.accred_months" :legacy="!!data.client.accredited" :can-edit="!!meRoles?.roles?.some((r: string) => r === 'admin' || r === 'gp')" bare @changed="refresh()" /></div>
      <div v-if="data.client.finvry_org_id" class="sec"><div><h3>Aidi Money</h3><p class="mut">The company's money account: approval, and switches for test accounts.</p></div><MoneyApprove :id="id" :status="data.client.status" :country="data.client.country" :is-test="data.client.is_test" :is-admin="!!meRoles?.roles?.includes('admin')" :flags="data.client.flags" :defaults="data.money_defaults" @changed="refresh()" /></div>
      <div class="sec"><div><h3>Money provider</h3><p class="mut">Who holds this client's money{{ data.client.country === 'US' ? ', in their own name' : '' }}.</p></div><ProviderPick :id="id" :country="data.client.country" :override="data.client.provider_override ?? null" :defaults="data.money_providers" :is-admin="!!meRoles?.roles?.includes('admin')" bare @changed="refresh()" /></div>
      <div class="sec"><div><h3>Account type</h3><p class="mut">Whether this is the family's own account or a client Aidi advises.</p></div>
        <label class="tgl"><span><b>The family's own account</b><em>Counts in Investments &amp; AUM as Aidi Wealth: Main Fund and in family net worth, not as assets advised for a third-party client.</em></span><input type="checkbox" role="switch" :checked="!!data.client.house" @change="act('house', { on: ($event.target as HTMLInputElement).checked })"><i /></label></div>
      <div class="sec id"><div><h3>Identity</h3><p class="mut">Checks and the documents {{ shortName }} gave.</p></div><IdentityCheck :api="'/api/wm/clients/' + id + '/identity'" staff :client-id="id" /></div>
    </section>
    <section v-else-if="tab === 'settings'" class="card stk">
      <div class="sec"><div><h3>Contact</h3><p class="mut">Who we write to, and the portal login.</p></div>
        <div class="ctc"><dl><dt>Name</dt><dd>{{ data.client.contact_name || '—' }}</dd><dt>Email</dt><dd>{{ data.client.email || '—' }}</dd><dt>Phone</dt><dd>{{ data.client.phone || '—' }}</dd></dl><button class="btn secondary" @click="det = true">Edit details</button></div></div>
      <div class="sec"><div><h3>Risk level</h3><p class="mut">How much risk {{ shortName }} is comfortable with. It shapes the mix and the review.</p></div><RiskCard :fit="data.summary.risk" :set-by="data.client.risk_set_by" :set-at="data.client.risk_set_at" mode="staff" :client-id="id" bare @saved="refresh()" /></div>
      <div class="sec"><div><h3>Asset types</h3><p class="mut">Turn off anything this client doesn't want: it's hidden from them, refused if they try to buy it, and left out of their mix and review.</p></div>
        <div class="astg"><label v-for="t in ASSET_TYPES" :key="t.key" class="tgl"><span><b>{{ t.label }}</b><em>{{ t.note }}</em></span><input type="checkbox" role="switch" :checked="!(data.client.assets_off ?? []).includes(t.key)" @change="toggleAsset(t.key, ($event.target as HTMLInputElement).checked)"><i /></label></div></div>
    </section>
    <template v-else-if="tab === 'fees'"><div class="card"><h3>Advisers</h3><div v-for="f in data.firms" :key="f.id" class="rw"><span><b>{{ f.name }}</b>{{ f.adviser_name ? ' · ' + f.adviser_name : '' }} · {{ f.terms_type === 'percent_of_fee' ? f.terms_rate + '% of their fee' : money(f.terms_amount, f.terms_currency) + ' flat' }}</span><button class="lk red" @click="act('link_firm', { link_id: f.id, delete: true })">Remove</button></div>
        <div class="g3 add"><select v-model="lf.firm_id"><option value="">Choose a firm</option><option v-for="x in firms?.firms ?? []" :key="x.id" :value="x.id">{{ x.name }}</option></select><input v-model="lf.adviser_name" placeholder="Adviser at the firm"><input v-model="lf.started_on" type="date"></div><button class="btn secondary sm" :disabled="!lf.firm_id" @click="act('link_firm', { ...lf })">Link adviser</button></div>
      <div class="card"><div class="fh"><h3>Billing</h3><NuxtLink class="btn sm" :to="{ path: '/wealth-mgmt/invoices/new', query: { client: id } }">+ New invoice</NuxtLink><button v-if="data.client.model === 'managed'" class="btn secondary sm" @click="act('advisory_invoice').then(() => ok = 'Advisory invoice created and emailed.')">Advisory invoice (this quarter)</button></div>
        <div v-for="f in data.fees" :key="f.id" class="rw"><span><NuxtLink :to="'/wealth-mgmt/invoices/' + f.id" class="fl">{{ f.number ?? 'Draft' }}</NuxtLink> · {{ f.kind === 'invoice' ? (f.lines?.[0]?.description ?? 'Invoice') : f.kind }}{{ f.period ? ' · ' + f.period : '' }} · {{ money(f.amount, f.currency) }}<em class="s">{{ f.method === 'transfer' ? 'Bank transfer' : f.method === 'online' ? 'Online (' + (f.currency === 'NGN' ? 'Paystack' : 'Stripe') + ')' : f.method ?? '' }}</em></span>
          <span class="fa"><span class="st" :class="f.status">{{ f.status }}</span><a v-if="f.invoice_doc_id" :href="'/api/wm/doc/' + f.invoice_doc_id" target="_blank">Invoice</a><a v-if="f.receipt_doc_id" :href="'/api/wm/doc/' + f.receipt_doc_id" target="_blank">Receipt</a>
            <button v-if="f.status === 'due'" class="lk" @click="feeAct(f.id, 'send')">{{ f.invoice_doc_id ? 'Resend' : 'Send invoice' }}</button><button v-if="f.status === 'due'" class="lk" @click="feeAct(f.id, 'paid')">Mark paid</button></span></div>
        <div class="g3 add"><select v-model="fee.kind"><option value="subscription">Subscription</option><option value="advisory">Advisory</option><option value="referral">Referral</option></select><input v-model="fee.period" placeholder="Period, e.g. Oct 2026"><input v-model="fee.amount" type="number" min="0" placeholder="Amount"></div><button class="btn secondary sm" :disabled="fee.amount === ''" @click="act('fee', { ...fee })">Add fee</button>
        <p class="mut">Paid fees post to the books of {{ data.client.entity }}. Subscription: {{ money(data.settings[data.client.country].subscription, data.settings[data.client.country].currency) }}/month.</p></div></template>
    <AppModal :open="det" title="Client details" wide @close="det = false"><div class="fm2"><div class="g3"><label>Name<input v-model="ed.name"></label><label>Type<select v-model="ed.kind"><option value="individual">Individual</option><option value="family">Family</option><option value="business">Business</option></select></label><label>Tag<input v-model="ed.tag"></label>
          <label>Service<select v-model="ed.model"><option value="advisor">Adviser-connected</option><option value="self_directed">Self-directed</option><option value="managed">Managed</option></select></label><label>Status<select v-model="ed.status"><option>prospect</option><option>onboarding</option><option>active</option><option>paused</option><option>closed</option></select></label>
          <label>Contracting entity<select v-model="ed.entity_id"><option v-for="e in data.entities" :key="e.id" :value="e.id">{{ e.name }}</option></select></label><label>Country<select v-model="ed.country"><option value="US">United States (Aidi Wealth LLC)</option><option value="NG">Nigeria (Aidi Technology Limited)</option></select></label><span />
          <label>Main contact<input v-model="ed.contact_name"></label><label>Email<input v-model="ed.email"></label><label>Phone<input v-model="ed.phone"></label></div><label>Notes<textarea v-model="ed.notes" rows="2" /></label></div><template #foot><button class="btn secondary danger" @click="delClient">Delete client</button><button class="btn secondary" @click="det = false">Cancel</button><button class="btn" @click="act('update', ed).then(() => { if (!msg) det = false })">Save details</button></template></AppModal>
  </section>
</template>
<style scoped>
.back { color: var(--c-muted); text-decoration: none; font-size: 13.5px; } .subl { margin: 4px 0 0; font-size: 13px; color: var(--c-muted); } .hd { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; } .hd h1 { margin: 2px 0; } .acts { display: flex; gap: 8px; } .mut { color: var(--c-muted); font-size: 13px; } .okm { color: var(--c-ok); } .error { color: var(--c-danger); }
.sub { display: flex; gap: 4px; background: var(--c-paper-2); padding: 4px; margin: 14px 0; width: fit-content; max-width: 100%; overflow-x: auto; } .sub button { background: none; border: 0; padding: 8px 14px; font: inherit; font-size: 14px; cursor: pointer; white-space: nowrap; } .sub .on { background: #fff; font-weight: 600; box-shadow: 0 1px 3px rgba(12,26,46,.08); }
.card { margin-bottom: 12px; } .card h3 { margin: 0 0 8px; font-size: 15px; } .tc { padding: 0; overflow-x: auto; } .ch { display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; } .table { width: 100%; border-collapse: collapse; font-size: 13.5px; } .table th { text-align: left; padding: 10px 14px; } .table td { padding: 11px 14px; border-bottom: 1px solid var(--c-rule); vertical-align: top; } .n { text-align: right; white-space: nowrap; } .s { display: block; font-size: 12.5px; color: var(--c-muted); } .pad { padding: 14px; margin: 0; }
.rw { display: flex; justify-content: space-between; gap: 10px; padding: 7px 0; border-top: 1px solid var(--c-rule); font-size: 13.5px; } .rw em { font-style: normal; color: var(--c-muted); font-size: 12.5px; } .lk { background: none; border: 0; color: var(--c-blue-deep); cursor: pointer; font: inherit; font-size: 12.5px; padding: 0; } .lk.red { color: var(--c-danger); }
.fm, .fm *, .fm2, .fm2 * { box-sizing: border-box; } .fm, .fm2 { display: flex; flex-direction: column; gap: 10px; } .g3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; } .add { margin: 10px 0 6px; } label { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: var(--c-muted); }
input, select, textarea { font: inherit; font-size: 14px; padding: 7px 9px; border: 1px solid var(--c-rule-strong); background: #fff; width: 100%; min-width: 0; box-sizing: border-box; } input[type=file] { width: auto; } .row { display: flex; gap: 12px; align-items: center; margin-top: 8px; } .lnk { display: flex; gap: 12px; align-items: center; margin-top: 14px; flex-wrap: wrap; }
.st { font-size: 12px; padding: 2px 8px; background: var(--c-paper-2); } .st.paid { background: rgba(29,90,134,.1); color: var(--c-ok); } .st.due { background: rgba(181,71,8,.09); color: var(--c-warn); }
@media (max-width: 900px) { .g3 { grid-template-columns: 1fr; } }
.fh { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; } .fa { display: flex; gap: 10px; align-items: center; } .fa a { color: var(--c-blue-deep); font-size: 12.5px; }
.fl { color: var(--c-blue-deep); font-weight: 500; text-decoration: none; } .fh .btn { text-decoration: none; }
.strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); background: #fff; border: 1px solid var(--c-rule); margin: 14px 0 4px; }
.strip button { font: inherit; text-align: left; background: none; border: 0; border-left: 1px solid var(--c-rule); padding: 12px 16px; display: flex; flex-direction: column; gap: 4px; cursor: pointer; color: var(--c-ink); min-width: 0; } .strip button:first-child { border-left: 0; } .strip button:hover { background: #fafaf8; }
.cap { font-size: 10.5px; text-transform: uppercase; letter-spacing: .07em; color: var(--c-muted); } .strip b { display: flex; align-items: center; gap: 7px; font-weight: 500; font-size: 13.5px; } .strip em { font-style: normal; font-size: 11.5px; color: var(--c-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.strip i { width: 7px; height: 7px; border-radius: 50%; background: #c9cdd3; flex: none; } .strip i.ok { background: #1f8a4c; } .strip i.w { background: #d18a00; } .strip i.b { background: #4a86b8; } .strip i.no { background: #c2412d; }
.stk { padding: 0 22px; } .sec { display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 28px; padding: 20px 0; border-top: 1px solid var(--c-rule); } .sec:first-child { border-top: 0; }
.sec h3 { margin: 0; font-size: 14px; } .sec > div:first-child p { margin: 4px 0 0; font-size: 12.5px; line-height: 1.5; }
.tgl { display: flex; flex-direction: row; text-align: left; justify-content: space-between; align-items: center; gap: 14px; padding: 12px 14px; border: 1px solid var(--c-rule); cursor: pointer; position: relative; } .tgl span { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; flex: 1; min-width: 0; } .tgl b { font-weight: 500; font-size: 13.5px; } .tgl em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.tgl input { position: absolute; opacity: 0; pointer-events: none; } .tgl i { width: 34px; height: 20px; border-radius: 10px; background: #d4d7dc; position: relative; flex: none; transition: background .15s; } .tgl i::after { content: ''; position: absolute; left: 3px; top: 3px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: left .15s; }
.tgl input:checked + i { background: var(--c-blue-deep); } .tgl input:checked + i::after { left: 17px; } .tgl input:focus-visible + i { outline: 2px solid #9dbfdc; outline-offset: 2px; }
.astg { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ctc { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; } .ctc dl { display: grid; grid-template-columns: 120px 1fr; gap: 8px 14px; margin: 0; font-size: 13.5px; } .ctc dt { color: var(--c-muted); } .ctc dd { margin: 0; }
.sec.id { grid-template-columns: 1fr; gap: 14px; }
@media (max-width: 860px) { .sec { grid-template-columns: 1fr; gap: 10px; } .astg { grid-template-columns: 1fr; } }
</style>
