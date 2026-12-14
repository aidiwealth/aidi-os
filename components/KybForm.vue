<script setup lang="ts">
// Business verification for a US company's own account (server/utils/caas-kyb.ts): the company, the people behind it,
// the documents the custodian then asks for, and the final submission. Used on Aidi Business (Money) and for a
// business client on Aidi; staff see it read-only. The custodian is never named here.
interface Req { kind: string; name: string; status: string }
interface P { key: string; name: string; email: string; roles: string[]; pct: number | null; last4: string | null; status: string; missing: Req[] }
interface K { started: boolean; company?: Record<string, string> | null; ein_last4?: string | null; people?: P[]; docs?: { target: string; type: string; name: string; at: string }[]; products?: { name: string; status: string }[]; missing?: Req[]; ready?: boolean; submitted_at?: string | null; status?: string | null }
const props = defineProps<{ api: string; upload: string; kyb: K; staff?: boolean; preview?: boolean }>()
const emit = defineEmits<{ (e: 'changed'): void }>()
const kv = ref<K>(props.kyb); watch(() => props.kyb, (v) => { kv.value = v })
const busy = ref(''), msg = ref(''), ok = ref(''), editCo = ref(false), addP = ref(false), agree = ref(false)
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.'
async function act(action: string, body: Record<string, unknown> = {}) {
  if (props.preview) { msg.value = 'Preview only.'; return false }
  busy.value = action; msg.value = ''; ok.value = ''
  try { const r = await $fetch<{ kyb?: K }>(props.api, { method: 'POST', body: { action, ...body } }); if (r?.kyb) kv.value = { ...kv.value, ...r.kyb }; emit('changed'); return true } catch (e) { msg.value = err(e); return false } finally { busy.value = '' }
}
const co = reactive({ name: '', dba: '', ein: '', structure: 'llc', btype: 'Other', formed: '', website: '', about: '', street: '', city: '', state: '', zip: '', country: 'US', ops_country: 'US' })
function startEdit() { Object.assign(co, kv.value.company ?? {}, { ein: '' }); editCo.value = true }
const coReady = computed(() => !!(co.name && co.street && co.city && co.state && co.zip && co.structure && (co.country !== 'US' || co.ein.replace(/\D/g, '').length === 9)))
async function saveCo() { if (await act('kyb_company', { ...co })) { editCo.value = false; co.ein = ''; view.value = 1 } }
const pp = reactive({ first: '', last: '', email: '', birthdate: '', cc: '1', phone: '', occupation: '', citizenship: 'US', residence: 'US', tax_id: '', pep: false, street: '', city: '', state: '', zip: '', control: false, pct: '' as string | number })
const hasControl = computed(() => (kv.value.people ?? []).some((x) => x.roles.includes('controlPerson')))
const pReady = computed(() => !!(pp.first && pp.last && /@/.test(pp.email) && pp.birthdate && pp.phone && pp.occupation && pp.street && pp.city && pp.state && pp.zip && (pp.control || Number(pp.pct) >= 10) && (pp.citizenship !== 'US' || pp.tax_id.replace(/\D/g, '').length === 9)))
async function savePerson() { if (await act('kyb_person', { ...pp, pct: Number(pp.pct) || 0 })) { addP.value = false; Object.assign(pp, { first: '', last: '', email: '', birthdate: '', phone: '', occupation: '', tax_id: '', pep: false, street: '', city: '', state: '', zip: '', control: false, pct: '' }); ok.value = 'Person added.' } }
async function removePerson(p: P) { if (await askConfirm('Remove ' + p.name + '?')) await act('kyb_person_remove', { key: p.key }) }
// Uploads go to the custodian; Aidi keeps only the file name.
const sub = reactive<Record<string, string>>({})
watch(() => kv.value.people, (ps) => { for (const p of ps ?? []) if (sub[p.key + 'governmentId'] === undefined) sub[p.key + 'governmentId'] = '' }, { immediate: true })
async function sendFile(target: string, type: string, ev: Event) {
  const input = ev.target as HTMLInputElement, f = input.files?.[0]; input.value = ''
  if (!f) return
  if (props.preview) { msg.value = 'Preview only.'; return }
  busy.value = target + ':' + type; msg.value = ''; ok.value = ''
  const fd = new FormData(); fd.append('target', target); fd.append('type', type); if (sub[target + type]) fd.append('sub', sub[target + type]!); fd.append('file', f)
  try { const r = await $fetch<{ kyb?: K }>(props.upload, { method: 'POST', body: fd }); if (r?.kyb) kv.value = { ...kv.value, ...r.kyb }; ok.value = f.name + ' uploaded.'; emit('changed') } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
const ans = reactive<Record<string, string>>({})
async function saveData(name: string) { if (await act('kyb_data', { name, value: ans[name] })) ans[name] = '' }

const LABEL: Record<string, string> = {
  w9: 'Form W-9', w8: 'Form W-8', certificateOfIncorporation: 'Certificate of incorporation', articlesOfAssociation: 'Articles of association', bylawsOrOperatingAgreement: 'Bylaws or operating agreement', bylaws: 'Bylaws',
  evidenceOfLegalStatus: 'Evidence of legal status (within 12 months)', articlesOfOrganization: 'Articles of organization', operatingAgreement: 'Operating agreement', partnershipAgreement: 'Partnership agreement',
  certificateOfGoodStanding: 'Certificate of good standing', certificateOfTrust: 'Certificate of trust', businessLicenseOrRegistration: 'Business licence or registration', certificateOfIncumbencyOrShareRegister: 'Certificate of incumbency or share register', certificateOfIncumbency: 'Certificate of incumbency',
  proofOfAuthorizedSignatories: 'Proof of who can sign for the company', authorizedSignerForm: 'Authorised signer form', proofOfPrincipalPlaceOfBusiness: 'Proof of business address (within 3 months, no PO box)', commercialRegister: 'Commercial register extract',
  sourceOfWealth: 'Source of wealth', financialCrimeComplianceQuestionnaire: 'Financial crime compliance questionnaire', organizationDocument: 'Organisation document', secFilingsAsEvidenceOfPublicTradingStatus: 'SEC filings',
  governmentId: 'Photo ID', proofOfAddress: 'Proof of home address (within 3 months)',
  businessName: 'Legal company name', dbaName: 'Trading name (DBA)', einTinIdentificationNumber: 'EIN', formationDate: 'Date formed', companyWebsiteAddress: 'Website', descriptionBusinessActivities: 'What the company does', mailingAddress: 'Mailing address', billingAddress: 'Billing address', billingContact: 'Billing contact',
  customerBaseLocations: 'Where your customers are', hasAuditor: 'Does the company have an auditor?', hasLegalCounsel: 'Does the company have legal counsel?', tradeStrategy: 'How you plan to use the account', activeCoinTokens: 'Coins you plan to hold', tradeVolumeUsd: 'Expected yearly volume (USD)', activeExchanges: 'Exchanges you use', walletAddress: 'A wallet address you use',
  controlPeople: 'Add the person who controls the company', beneficialOwners: 'Add everyone who owns 10% or more'
}
const label = (n: string) => LABEL[n] ?? n.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase())
const STRUCT: [string, string][] = [['llc', 'LLC'], ['corporationCAndS', 'Corporation (C or S)'], ['partnershipLimitedAndLLP', 'Limited partnership or LLP'], ['generalPartnership', 'General partnership'], ['soleProprietorship', 'Sole proprietorship'], ['trusts', 'Trust'], ['privateInvestmentOrFoundation', 'Private investment company or foundation'], ['specialPurposeVehicle', 'Special purpose vehicle'], ['publiclyTraded', 'Publicly traded'], ['unincorporatedBusiness', 'Unincorporated business']]
const BTYPE: [string, string][] = [['Other', 'Other (most companies)'], ['Crypto Services', 'Crypto services'], ['Money Services Business (MSB)', 'Money services business'], ['NBFI', 'Non-bank financial institution']]
const COUNTRIES: [string, string][] = [['US', 'United States'], ['NG', 'Nigeria'], ['GB', 'United Kingdom'], ['CA', 'Canada'], ['GH', 'Ghana'], ['KE', 'Kenya'], ['ZA', 'South Africa'], ['IN', 'India'], ['DE', 'Germany'], ['FR', 'France']]
const ID_SUB: [string, string][] = [['pp', 'Passport'], ['dl', "Driver's licence"], ['id', 'ID card']]
const ini = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join('')
const bizDocs = computed(() => (kv.value.missing ?? []).filter((r) => r.kind === 'document'))
const bizData = computed(() => (kv.value.missing ?? []).filter((r) => r.kind === 'data' || r.kind === 'businessInformation'))
const bizPeople = computed(() => (kv.value.missing ?? []).filter((r) => r.kind === 'associatedPerson'))
const personData = computed(() => (kv.value.people ?? []).flatMap((p) => p.missing.filter((r) => r.kind !== 'document').map((r) => ({ p, r }))))
const openItems = computed(() => bizDocs.value.length + bizData.value.length + (kv.value.people ?? []).reduce((a, p) => a + p.missing.length, 0))
// Each group of documents: what the custodian still needs and what has been sent, side by side.
type Item = { kind: 'doc' | 'data'; type: string; done: boolean; file?: string }
const roleText = (p: P) => [p.roles.includes('controlPerson') ? 'Controls the company' : '', p.pct ? 'Owns ' + p.pct + '%' : ''].filter(Boolean).join(' · ')
const groups = computed(() => {
  const k = kv.value, out: { key: string; who: string; sub: string; items: Item[] }[] = []
  if (!k.company) return out
  const sent = (t: string) => (k.docs ?? []).filter((d) => d.target === t).map((d) => ({ kind: 'doc' as const, type: d.type, done: true, file: d.name }))
  out.push({ key: 'business', who: k.company.name ?? 'Company', sub: 'Company documents', items: [...bizDocs.value.map((r) => ({ kind: 'doc' as const, type: r.name, done: false })), ...bizData.value.map((r) => ({ kind: 'data' as const, type: r.name, done: false })), ...sent('business')] })
  for (const p of k.people ?? []) out.push({ key: p.key, who: p.name, sub: roleText(p), items: [...p.missing.filter((r) => r.kind === 'document').map((r) => ({ kind: 'doc' as const, type: r.name, done: false })), ...sent(p.key)] })
  return out
})
const docTotals = computed(() => { const all = groups.value.flatMap((g) => g.items); return { done: all.filter((x) => x.done).length, all: all.length } })
const owned = computed(() => (kv.value.people ?? []).reduce((a, p) => a + (p.pct ?? 0), 0))
const stepState = computed(() => [
  !!kv.value.company,
  hasControl.value,
  !!kv.value.company && openItems.value === 0 && !bizPeople.value.length,
  !!kv.value.submitted_at
])
const now = computed(() => Math.max(0, stepState.value.findIndex((x) => !x)))
const view = ref<number | null>(null)
const cur = computed(() => view.value ?? now.value)
const go = (i: number) => { view.value = i; msg.value = ''; ok.value = '' }
const STEPS = ['Company', 'People', 'Documents', 'Review and submit']
const nP = computed(() => (kv.value.people ?? []).length)
const stepNote = computed(() => [
  kv.value.company?.name ?? 'Name, structure, address',
  nP.value ? nP.value + (nP.value === 1 ? ' person' : ' people') + (owned.value ? ' · ' + owned.value + '% owned' : '') : 'Control person and owners',
  !kv.value.company ? 'Listed after the company' : openItems.value ? openItems.value + ' still needed' : docTotals.value.all ? 'All sent' : 'Nothing needed yet',
  kv.value.ready ? 'Ready to submit' : 'After everything else'
])
const verdict = computed(() => kv.value.status === 'approved' ? 'ok' : kv.value.status === 'declined' ? 'bad' : kv.value.submitted_at ? 'wait' : null)
const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const SEG = ['#1f4e79', '#4f7fa8', '#8db3d3', '#c4d9ea', '#2e6c99']
const structName = (v?: string) => STRUCT.find(([x]) => x === v)?.[1] ?? v ?? ''
const countryName = (v?: string) => COUNTRIES.find(([x]) => x === v)?.[1] ?? v ?? ''
</script>
<template>
  <section class="kb">
    <header class="hd">
      <div><h3>Verify your company</h3><p class="sub">Your account is held in the company's name by a regulated custodian. These details go straight to them.</p></div>
      <div v-if="!kv.submitted_at" class="prg"><span>{{ stepState.filter(Boolean).length }} of 4 done</span><i><b :style="{ width: (stepState.filter(Boolean).length / 4) * 100 + '%' }" /></i></div>
      <span v-else class="pill" :class="verdict">{{ verdict === 'ok' ? 'Approved' : verdict === 'bad' ? 'Not approved' : 'Being checked' }}</span>
    </header>

    <!-- Submitted: where it is -->
    <div v-if="kv.submitted_at" class="done">
      <ol class="tl">
        <li class="ok"><span>✓</span><div><b>Submitted</b><em>{{ fmtDate(kv.submitted_at) }} · {{ kv.company?.name }}</em></div></li>
        <li :class="verdict === 'ok' ? 'ok' : verdict === 'bad' ? 'bad' : 'on'"><span>{{ verdict === 'ok' ? '✓' : verdict === 'bad' ? '!' : '' }}</span><div><b>Custodian review</b><em>{{ verdict === 'ok' ? 'Approved' : verdict === 'bad' ? 'Not approved. Aidi will be in touch about next steps.' : 'Usually a few working days. If anything else is needed, Aidi contacts you.' }}</em></div></li>
        <li :class="verdict === 'ok' ? 'on' : ''"><span /><div><b>Aidi review</b><em>We check and switch your account on, usually within a working day</em></div></li>
        <li><span /><div><b>Account open</b><em>Your US account number appears here</em></div></li>
      </ol>
      <button v-if="verdict === 'wait' && !staff" class="btn sm secondary" type="button" :disabled="!!busy" @click="act('kyb_refresh')">{{ busy === 'kyb_refresh' ? 'Checking…' : 'Check again' }}</button>
    </div>

    <div v-else class="wz">
      <!-- Steps -->
      <nav class="rail" aria-label="Steps">
        <button v-for="(t, i) in STEPS" :key="t" type="button" class="rs" :class="{ ok: stepState[i], on: i === cur }" :disabled="i > 0 && !kv.company" @click="go(i)">
          <span class="c">{{ stepState[i] ? '✓' : i + 1 }}</span><span class="tx"><b>{{ t }}</b><em>{{ stepNote[i] }}</em></span>
        </button>
        <div class="pv"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="5" y="11" width="14" height="10" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg><p>Aidi keeps only names, roles, the last four digits of tax IDs and file names. Files go to the custodian only.</p></div>
      </nav>

      <div class="pane">
        <p v-if="msg" class="error">{{ msg }}</p><p v-if="ok" class="okm">{{ ok }}</p>

        <!-- 1. Company -->
        <template v-if="cur === 0">
          <div class="ph"><div><h4>The company</h4><p class="sub">Exactly as on your formation documents.</p></div><button v-if="kv.company && !editCo && !staff" class="btn sm secondary" type="button" @click="startEdit">Edit</button></div>
          <template v-if="kv.company && !editCo">
            <dl class="sum">
              <div><dt>Legal name</dt><dd>{{ kv.company.name }}</dd></div>
              <div><dt>Trading name</dt><dd>{{ kv.company.dba || '—' }}</dd></div>
              <div><dt>Structure</dt><dd>{{ structName(kv.company.structure) }}</dd></div>
              <div><dt>EIN</dt><dd>{{ kv.ein_last4 ? '•• •••' + kv.ein_last4 : '—' }}</dd></div>
              <div><dt>Formed</dt><dd>{{ kv.company.formed ? fmtDate(kv.company.formed) : '—' }}</dd></div>
              <div><dt>Incorporated in</dt><dd>{{ countryName(kv.company.country) }}</dd></div>
              <div class="w"><dt>Business address</dt><dd>{{ [kv.company.street, kv.company.city, kv.company.state, kv.company.zip].filter(Boolean).join(', ') }}</dd></div>
              <div class="w"><dt>What it does</dt><dd>{{ kv.company.about || '—' }}</dd></div>
            </dl>
            <div v-if="!staff" class="nav"><span /><button class="btn" type="button" @click="go(1)">Continue to people</button></div>
          </template>
          <p v-else-if="staff" class="empty">The company has not sent its details yet.</p>
          <template v-else>
            <fieldset><legend>Identity</legend>
              <div class="g2"><label class="fl"><small>Legal company name</small><input v-model="co.name" autocomplete="organization"></label><label class="fl"><small>Trading name <i>(if different)</i></small><input v-model="co.dba"></label></div>
              <div class="g3"><label class="fl"><small>Structure</small><select v-model="co.structure"><option v-for="[v, t] in STRUCT" :key="v" :value="v">{{ t }}</option></select></label>
                <label class="fl"><small>EIN</small><input v-model="co.ein" inputmode="numeric" placeholder="12-3456789" autocomplete="off"></label>
                <label class="fl"><small>Date formed</small><input v-model="co.formed" type="date"></label></div>
            </fieldset>
            <fieldset><legend>What it does</legend>
              <div class="g2"><label class="fl"><small>Type of business</small><select v-model="co.btype"><option v-for="[v, t] in BTYPE" :key="v" :value="v">{{ t }}</option></select></label><label class="fl"><small>Website <i>(optional)</i></small><input v-model="co.website" placeholder="https://"></label></div>
              <label class="fl"><small>In one line</small><input v-model="co.about" placeholder="For example: software for clinics"></label>
            </fieldset>
            <fieldset><legend>Where it is</legend>
              <label class="fl"><small>Business address <i>(no PO boxes)</i></small><input v-model="co.street" autocomplete="address-line1"></label>
              <div class="g3"><label class="fl"><small>City</small><input v-model="co.city"></label><label class="fl"><small>State</small><input v-model="co.state" maxlength="30"></label><label class="fl"><small>ZIP</small><input v-model="co.zip" maxlength="12"></label></div>
              <div class="g2"><label class="fl"><small>Country of incorporation</small><select v-model="co.country"><option v-for="[c, n] in COUNTRIES" :key="c" :value="c">{{ n }}</option></select></label><label class="fl"><small>Main country of operations</small><select v-model="co.ops_country"><option v-for="[c, n] in COUNTRIES" :key="c" :value="c">{{ n }}</option></select></label></div>
            </fieldset>
            <div class="nav"><button v-if="editCo" class="lk" type="button" @click="editCo = false">Cancel</button><span v-else /><button class="btn" type="button" :disabled="!!busy || !coReady" @click="saveCo">{{ busy === 'kyb_company' ? 'Saving…' : 'Save and continue' }}</button></div>
          </template>
        </template>

        <!-- 2. People -->
        <template v-else-if="cur === 1">
          <div class="ph"><div><h4>The people behind it</h4><p class="sub">One person who controls the company, and everyone who owns 10% or more.</p></div></div>
          <div v-if="(kv.people ?? []).length" class="own">
            <div class="ob"><i v-for="(p, i) in (kv.people ?? []).filter((x) => x.pct)" :key="p.key" :style="{ width: p.pct + '%', background: SEG[i % SEG.length] }" :title="p.name + ' ' + p.pct + '%'" /></div>
            <span><b>{{ owned }}%</b> of ownership listed{{ owned < 100 ? ' · the rest is held by people under 10%' : '' }}</span>
          </div>
          <div class="pg">
            <div v-for="p in kv.people ?? []" :key="p.key" class="pc">
              <div class="pt"><span class="av">{{ ini(p.name) }}</span><div><b>{{ p.name }}</b><em>{{ p.email }}</em></div><button v-if="!staff" class="x" type="button" :aria-label="'Remove ' + p.name" :disabled="!!busy" @click="removePerson(p)">×</button></div>
              <div class="chips"><span v-if="p.roles.includes('controlPerson')" class="chip">Control person</span><span v-if="p.pct" class="chip">Owner · {{ p.pct }}%</span><span v-if="p.last4" class="chip mut">SSN ···{{ p.last4 }}</span></div>
              <span class="ps" :class="p.missing.length ? 'wait' : 'on'"><i />{{ p.missing.length ? p.missing.length + (p.missing.length === 1 ? ' document' : ' documents') + ' needed' : 'Ready' }}</span>
            </div>
            <button v-if="!staff && !addP" type="button" class="pc add" @click="addP = true; pp.control = !hasControl"><span>+</span><b>Add a person</b><em>{{ hasControl ? 'An owner with 10% or more' : 'Start with the person who controls the company' }}</em></button>
          </div>
          <p v-if="staff && !(kv.people ?? []).length" class="empty">No one added yet.</p>

          <div v-if="addP" class="drawer">
            <div class="dh"><b>Add a person</b><button class="x" type="button" aria-label="Close" @click="addP = false">×</button></div>
            <fieldset><legend>Their role</legend>
              <div class="rl"><button type="button" class="tile" :class="{ on: pp.control }" :disabled="hasControl" @click="pp.control = !pp.control"><b>Controls the company</b><em>{{ hasControl ? 'Already added' : 'CEO, managing member or similar' }}</em></button>
                <label class="tile"><b>Ownership</b><span class="sfx"><input v-model="pp.pct" type="number" min="0" max="100" step="0.01" placeholder="0"><em>%</em></span></label></div>
            </fieldset>
            <fieldset><legend>About them</legend>
              <div class="g3"><label class="fl"><small>First name</small><input v-model="pp.first"></label><label class="fl"><small>Last name</small><input v-model="pp.last"></label><label class="fl"><small>Email</small><input v-model="pp.email" type="email"></label></div>
              <div class="g3"><label class="fl"><small>Date of birth</small><input v-model="pp.birthdate" type="date"></label>
                <label class="fl"><small>Phone</small><span class="phn"><span class="pl">+</span><input v-model="pp.cc" class="cc" aria-label="Country code" maxlength="4"><input v-model="pp.phone" type="tel" aria-label="Phone number" placeholder="555 000 0000"></span></label>
                <label class="fl"><small>Occupation</small><input v-model="pp.occupation"></label></div>
            </fieldset>
            <fieldset><legend>Home address</legend>
              <label class="fl"><small>Street</small><input v-model="pp.street"></label>
              <div class="g3"><label class="fl"><small>City</small><input v-model="pp.city"></label><label class="fl"><small>State</small><input v-model="pp.state" maxlength="30"></label><label class="fl"><small>ZIP</small><input v-model="pp.zip" maxlength="12"></label></div>
            </fieldset>
            <fieldset><legend>Citizenship and tax</legend>
              <div class="g3"><label class="fl"><small>Citizenship</small><select v-model="pp.citizenship"><option v-for="[c, n] in COUNTRIES" :key="c" :value="c">{{ n }}</option></select></label>
                <label class="fl"><small>Country they live in</small><select v-model="pp.residence"><option v-for="[c, n] in COUNTRIES" :key="c" :value="c">{{ n }}</option></select></label>
                <label class="fl"><small>{{ pp.citizenship === 'US' ? 'Social Security number' : 'SSN or ITIN (if any)' }}</small><input v-model="pp.tax_id" inputmode="numeric" autocomplete="off" placeholder="123-45-6789"></label></div>
              <div class="fl"><small>Do they hold, or have they held, a senior public role? (or are close family of someone who has)</small><div class="yn"><button type="button" :class="{ on: !pp.pep }" @click="pp.pep = false">No</button><button type="button" :class="{ on: pp.pep }" @click="pp.pep = true">Yes</button></div></div>
            </fieldset>
            <div class="nav"><button class="lk" type="button" @click="addP = false">Cancel</button><button class="btn" type="button" :disabled="!!busy || !pReady" @click="savePerson">{{ busy === 'kyb_person' ? 'Adding…' : 'Add person' }}</button></div>
          </div>
          <div v-else-if="!staff" class="nav"><button class="lk" type="button" @click="go(0)">← Company</button><button class="btn" type="button" :disabled="!hasControl" @click="go(2)">Continue to documents</button></div>
        </template>

        <!-- 3. Documents -->
        <template v-else-if="cur === 2">
          <div class="ph"><div><h4>Documents and a few answers</h4><p class="sub">The custodian lists what it needs from the company and each person. PDF, JPEG, PNG, HEIC or TIFF, up to 20 MB.</p></div><span v-if="docTotals.all" class="cnt">{{ docTotals.done }} of {{ docTotals.all }}</span></div>
          <p v-for="r in bizPeople" :key="r.name" class="warn">{{ label(r.name) }} <button class="lk" type="button" @click="go(1)">Go to people</button></p>
          <div v-for="g in groups" :key="g.key" class="grp">
            <div class="gh"><span class="av sm">{{ g.key === 'business' ? '' : ini(g.who) }}<svg v-if="g.key === 'business'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 21V5h10v16M14 9h6v12M7 9h4M7 13h4M7 17h4" /></svg></span><div><b>{{ g.who }}</b><em>{{ g.sub }}</em></div></div>
            <p v-if="!g.items.length" class="none">Nothing needed.</p>
            <div v-for="it in g.items" :key="it.type + it.done" class="it" :class="{ ok: it.done }">
              <span class="ck2">{{ it.done ? '✓' : '' }}</span>
              <div class="itx"><b>{{ label(it.type) }}</b><em v-if="it.done">Sent · {{ it.file }}</em><em v-else-if="it.kind === 'data'">A short answer</em><em v-else>Needed</em></div>
              <template v-if="!staff">
                <template v-if="it.kind === 'data'"><input v-model="ans[it.type]" class="ans" :aria-label="label(it.type)"><button class="btn sm secondary" type="button" :disabled="!!busy || !ans[it.type]" @click="saveData(it.type)">Save</button></template>
                <template v-else>
                  <select v-if="it.type === 'governmentId' && !it.done" v-model="sub[g.key + it.type]" class="sel" aria-label="Type of ID"><option value="" disabled>Type of ID</option><option v-for="[v, t] in ID_SUB" :key="v" :value="v">{{ t }}</option></select>
                  <label class="upl" :class="{ lt: it.done }"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></svg>{{ busy === g.key + ':' + it.type ? 'Uploading…' : it.done ? 'Replace' : 'Upload' }}<input type="file" accept="application/pdf,image/jpeg,image/png,image/heic,image/heif,image/tiff" :disabled="!!busy || (it.type === 'governmentId' && !it.done && !sub[g.key + it.type])" @change="sendFile(g.key, it.type, $event)"></label>
                </template>
              </template>
            </div>
          </div>
          <p v-for="{ p, r } in personData" :key="'pd' + p.key + r.name" class="warn">{{ p.name }}: {{ label(r.name) }} is missing. Remove them and add them again with it filled in.</p>
          <div v-if="!staff" class="nav"><button class="lk" type="button" @click="go(1)">← People</button><span class="rt"><button class="lk" type="button" :disabled="!!busy" @click="act('kyb_refresh')">{{ busy === 'kyb_refresh' ? 'Checking…' : 'Check again' }}</button><button class="btn" type="button" :disabled="!stepState[2]" @click="go(3)">Continue to review</button></span></div>
        </template>

        <!-- 4. Review and submit -->
        <template v-else>
          <div class="ph"><div><h4>Review and submit</h4><p class="sub">Once submitted, nothing can be changed.</p></div></div>
          <div class="rv">
            <button type="button" class="rr" @click="go(0)"><span class="ck2" :class="{ ok: stepState[0] }">{{ stepState[0] ? '✓' : '' }}</span><div><b>Company</b><em>{{ kv.company?.name }} · {{ structName(kv.company?.structure) }}</em></div><i>Edit</i></button>
            <button type="button" class="rr" @click="go(1)"><span class="ck2" :class="{ ok: stepState[1] }">{{ stepState[1] ? '✓' : '' }}</span><div><b>People</b><em>{{ (kv.people ?? []).map((p) => p.name).join(', ') || 'None yet' }}</em></div><i>Edit</i></button>
            <button type="button" class="rr" @click="go(2)"><span class="ck2" :class="{ ok: stepState[2] }">{{ stepState[2] ? '✓' : '' }}</span><div><b>Documents</b><em>{{ docTotals.done }} sent{{ openItems ? ' · ' + openItems + ' still needed' : '' }}</em></div><i>Edit</i></button>
          </div>
          <template v-if="!staff">
            <label class="agr" :class="{ dim: !kv.ready }"><input v-model="agree" type="checkbox" :disabled="!kv.ready"><span>I confirm the details are true and complete, and agree to the custodian's account agreements (custody and trading) on behalf of {{ (kv.company?.name || 'the company').replace(/\.$/, '') }}.</span></label>
            <div class="nav"><button class="lk" type="button" @click="go(2)">← Documents</button><button class="btn" type="button" :disabled="!!busy || !kv.ready || !agree" @click="act('kyb_submit', { agree: true })">{{ busy === 'kyb_submit' ? 'Submitting…' : 'Submit for verification' }}</button></div>
            <p v-if="!kv.ready" class="sub">Available once every step above has a tick.</p>
          </template>
          <p v-else class="empty">{{ kv.ready ? 'Ready for the company to submit.' : 'Not ready yet.' }}</p>
        </template>
      </div>
    </div>
  </section>
</template>
<style scoped>
.kb { border: 1px solid var(--c-rule); background: #fff; }
.hd { display: flex; justify-content: space-between; align-items: center; gap: 20px; padding: 20px 24px; border-bottom: 1px solid var(--c-rule); } .hd h3 { margin: 0; font-size: 16px; }
.sub { font-size: 12.5px; color: var(--c-muted); margin: 3px 0 0; line-height: 1.45; }
.prg { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; font-size: 12px; color: var(--c-ink-soft); flex: none; } .prg i { width: 160px; height: 4px; background: #e9eef3; display: block; } .prg b { display: block; height: 100%; background: var(--c-blue-deep); }
.pill { font-size: 12px; font-weight: 600; padding: 4px 10px; border: 1px solid var(--c-rule); white-space: nowrap; } .pill.ok { color: #2e7d4f; } .pill.wait { color: #a5620f; } .pill.bad { color: #b42318; }
.wz { display: grid; grid-template-columns: 250px minmax(0, 1fr); min-height: 420px; }
.rail { border-right: 1px solid var(--c-rule); background: #fafbfc; padding: 14px 0; display: flex; flex-direction: column; }
.rs { display: flex; gap: 12px; align-items: flex-start; text-align: left; background: none; border: 0; border-left: 2px solid transparent; padding: 12px 18px; cursor: pointer; font: inherit; color: inherit; }
.rs:disabled { cursor: default; opacity: .5; } .rs:not(:disabled):hover { background: #f3f8fc; }
.rs.on { border-left-color: var(--c-blue-deep); background: #fff; }
.rs .c { width: 24px; height: 24px; border-radius: 50%; border: 1px solid var(--c-rule-strong); display: grid; place-items: center; font-size: 11.5px; font-weight: 700; color: var(--c-muted); background: #fff; flex: none; }
.rs.on .c { border-color: var(--c-blue-deep); color: var(--c-blue-deep); } .rs.ok .c { background: #2e7d4f; border-color: #2e7d4f; color: #fff; }
.rs .tx { display: flex; flex-direction: column; min-width: 0; } .rs b { font-size: 13.5px; } .rs em { font-style: normal; font-size: 12px; color: var(--c-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pv { margin-top: auto; padding: 16px 18px 6px; display: flex; gap: 8px; color: var(--c-muted); } .pv svg { width: 15px; height: 15px; flex: none; margin-top: 2px; } .pv p { margin: 0; font-size: 11.5px; line-height: 1.5; }
.pane { padding: 22px 28px; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.ph { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; } .ph h4 { margin: 0; font-size: 15px; }
.cnt { font-size: 12.5px; font-weight: 600; color: var(--c-ink-soft); white-space: nowrap; }
.error, .okm { margin: 0; font-size: 12.5px; } .okm { color: #2e7d4f; }
.empty { margin: 0; font-size: 13px; color: var(--c-muted); padding: 18px; border: 1px dashed var(--c-rule-strong); text-align: center; }
fieldset { border: 0; border-top: 1px solid var(--c-rule); margin: 0; padding: 14px 0 0; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
legend { font-size: 11.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--c-muted); padding: 0 10px 0 0; }
.g3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; } .g2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.fl { display: flex; flex-direction: column; gap: 5px; min-width: 0; } .fl small { font-size: 12px; color: var(--c-ink-soft); } .fl small i { color: var(--c-muted); font-style: normal; }
.fl input, .fl select, .ans, .sel { border: 1px solid var(--c-rule-strong); padding: 8px 10px; font: inherit; font-size: 13.5px; background: #fff; min-width: 0; height: 38px; }
.nav { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding-top: 16px; border-top: 1px solid var(--c-rule); } .rt { display: flex; align-items: center; gap: 16px; }
.lk { background: none; border: 0; padding: 0; color: var(--c-blue-deep); font: inherit; font-size: 13px; cursor: pointer; }
.sum { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; border-top: 1px solid var(--c-rule); border-left: 1px solid var(--c-rule); }
.sum > div { padding: 12px 14px; border-right: 1px solid var(--c-rule); border-bottom: 1px solid var(--c-rule); min-width: 0; } .sum .w { grid-column: span 3; }
.sum dt { font-size: 11.5px; color: var(--c-muted); } .sum dd { margin: 2px 0 0; font-size: 13.5px; font-weight: 600; overflow-wrap: anywhere; }
/* People */
.own { display: flex; flex-direction: column; gap: 6px; } .ob { height: 8px; background: #eef1f4; display: flex; } .ob i { display: block; height: 100%; } .own span { font-size: 12.5px; color: var(--c-ink-soft); }
.pg { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.pc { border: 1px solid var(--c-rule); padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; background: #fff; min-width: 0; }
.pt { display: flex; align-items: center; gap: 12px; } .pt > div { flex: 1; min-width: 0; display: flex; flex-direction: column; } .pt b { font-size: 14px; } .pt em { font-style: normal; font-size: 12px; color: var(--c-muted); overflow: hidden; text-overflow: ellipsis; }
.av { width: 36px; height: 36px; border-radius: 50%; background: #e6eef6; color: var(--c-blue-deep); display: grid; place-items: center; font-weight: 700; font-size: 12.5px; flex: none; } .av.sm { width: 30px; height: 30px; font-size: 11.5px; } .av svg { width: 16px; height: 16px; }
.x { background: none; border: 0; font-size: 20px; line-height: 1; color: var(--c-muted); cursor: pointer; padding: 0 2px; } .x:hover { color: #b42318; }
.chips { display: flex; gap: 6px; flex-wrap: wrap; } .chip { font-size: 11.5px; padding: 3px 8px; background: #f3f8fc; color: var(--c-blue-deep); font-weight: 600; } .chip.mut { background: #f4f5f6; color: var(--c-ink-soft); font-weight: 500; }
.ps { font-size: 12px; font-weight: 600; display: flex; align-items: center; gap: 6px; } .ps i { width: 7px; height: 7px; border-radius: 50%; } .ps.on { color: #2e7d4f; } .ps.on i { background: #2e7d4f; } .ps.wait { color: #a5620f; } .ps.wait i { background: #c98a1a; }
.pc.add { border-style: dashed; border-color: var(--c-rule-strong); align-items: flex-start; justify-content: center; cursor: pointer; font: inherit; text-align: left; gap: 2px; min-height: 118px; } .pc.add:hover { background: #f3f8fc; border-color: #9dbfdc; }
.pc.add span { font-size: 20px; color: var(--c-blue-deep); line-height: 1; } .pc.add b { font-size: 13.5px; color: var(--c-blue-deep); } .pc.add em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.drawer { border: 1px solid #9dbfdc; padding: 16px 18px; display: flex; flex-direction: column; gap: 14px; }
.dh { display: flex; justify-content: space-between; align-items: center; } .dh b { font-size: 14px; }
.rl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.tile { border: 1px solid var(--c-rule-strong); background: #fff; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; text-align: left; font: inherit; cursor: pointer; } .tile b { font-size: 13px; } .tile em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.tile.on { border-color: #9dbfdc; background: #f3f8fc; } .tile:disabled { opacity: .55; cursor: default; } label.tile { cursor: default; }
.sfx { display: flex; align-items: center; border: 1px solid var(--c-rule-strong); height: 34px; width: 120px; } .sfx input { border: 0; height: 32px; flex: 1; min-width: 0; padding: 0 8px; font: inherit; } .sfx em { padding: 0 10px; }
.phn { display: flex; border: 1px solid var(--c-rule-strong); height: 38px; background: #fff; } .phn input { border: 0 !important; height: 36px !important; flex: 1; min-width: 0; } .phn .pl { padding: 0 0 0 10px; align-self: center; color: var(--c-muted); font-size: 13.5px; } .phn .cc { width: 42px; flex: none; border-right: 1px solid var(--c-rule) !important; padding-left: 2px !important; }
.yn { display: flex; border: 1px solid var(--c-rule-strong); width: fit-content; } .yn button { font: inherit; font-size: 13px; padding: 7px 18px; background: #fff; border: 0; cursor: pointer; } .yn button + button { border-left: 1px solid var(--c-rule-strong); } .yn button.on { background: #f3f8fc; color: var(--c-blue-deep); font-weight: 600; }
/* Documents */
.warn { margin: 0; font-size: 12.5px; color: #a5620f; display: flex; gap: 10px; align-items: baseline; }
.grp { border: 1px solid var(--c-rule); }
.gh { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: #fafbfc; border-bottom: 1px solid var(--c-rule); } .gh > div { display: flex; flex-direction: column; } .gh b { font-size: 13.5px; } .gh em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.none { margin: 0; padding: 12px 16px; font-size: 12.5px; color: var(--c-muted); }
.it { display: flex; align-items: center; gap: 12px; padding: 12px 16px; } .it + .it { border-top: 1px solid var(--c-rule); }
.ck2 { width: 20px; height: 20px; border-radius: 50%; border: 1.5px solid var(--c-rule-strong); display: grid; place-items: center; font-size: 11px; font-weight: 700; color: #fff; flex: none; background: #fff; }
.it.ok .ck2, .ck2.ok { background: #2e7d4f; border-color: #2e7d4f; }
.itx { flex: 1; min-width: 0; display: flex; flex-direction: column; } .itx b { font-size: 13px; font-weight: 600; } .itx em { font-style: normal; font-size: 12px; color: #a5620f; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .it.ok .itx em { color: var(--c-muted); }
.ans { width: 220px; height: 34px; } .sel { height: 34px; padding: 4px 8px; font-size: 12.5px; }
.upl { position: relative; display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 14px; border: 1px solid var(--c-blue-deep); color: var(--c-blue-deep); font-size: 12.5px; font-weight: 600; cursor: pointer; background: #fff; white-space: nowrap; }
.upl svg { width: 14px; height: 14px; } .upl:hover { background: #f3f8fc; } .upl.lt { border-color: var(--c-rule-strong); color: var(--c-ink-soft); font-weight: 500; }
.upl input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
/* Review */
.rv { border: 1px solid var(--c-rule); } .rr { width: 100%; display: flex; align-items: center; gap: 12px; padding: 14px 16px; background: #fff; border: 0; font: inherit; text-align: left; cursor: pointer; } .rr + .rr { border-top: 1px solid var(--c-rule); } .rr:hover { background: #fafbfc; }
.rr > div { flex: 1; min-width: 0; display: flex; flex-direction: column; } .rr b { font-size: 13.5px; } .rr em { font-style: normal; font-size: 12.5px; color: var(--c-muted); } .rr i { font-style: normal; font-size: 12.5px; color: var(--c-blue-deep); }
.agr { display: flex; gap: 10px; align-items: flex-start; font-size: 13px; line-height: 1.5; padding: 14px 16px; border: 1px solid var(--c-rule); } .agr input { margin-top: 3px; } .agr.dim { opacity: .55; }
/* Submitted */
.done { padding: 24px 28px; display: flex; flex-direction: column; gap: 18px; align-items: flex-start; }
.tl { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.tl li { display: flex; gap: 14px; position: relative; padding-bottom: 20px; } .tl li:last-child { padding-bottom: 0; }
.tl li:not(:last-child)::after { content: ''; position: absolute; left: 11px; top: 26px; bottom: 2px; width: 1px; background: var(--c-rule-strong); }
.tl span { width: 23px; height: 23px; border-radius: 50%; border: 1.5px solid var(--c-rule-strong); background: #fff; display: grid; place-items: center; font-size: 11.5px; font-weight: 700; color: #fff; flex: none; }
.tl li.ok span { background: #2e7d4f; border-color: #2e7d4f; } .tl li.bad span { background: #b42318; border-color: #b42318; } .tl li.on span { border-color: #c98a1a; box-shadow: inset 0 0 0 4px #fff; background: #c98a1a; }
.tl b { font-size: 13.5px; display: block; } .tl em { font-style: normal; font-size: 12.5px; color: var(--c-muted); } .tl li:not(.ok):not(.on):not(.bad) b { color: var(--c-muted); }
@media (max-width: 860px) { .wz { grid-template-columns: 1fr; } .rail { border-right: 0; border-bottom: 1px solid var(--c-rule); flex-direction: row; overflow-x: auto; padding: 0; } .rs { border-left: 0; border-bottom: 2px solid transparent; padding: 12px 14px; } .rs.on { border-bottom-color: var(--c-blue-deep); } .rs em, .pv { display: none; } .pane { padding: 18px 16px; } .g3, .g2, .pg, .rl, .sum { grid-template-columns: 1fr; } .sum .w { grid-column: auto; } .it { flex-wrap: wrap; } .ans { width: 100%; } .hd { flex-direction: column; align-items: flex-start; } .prg { align-items: flex-start; } }
</style>
