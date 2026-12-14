<script setup lang="ts">
// A US customer's own BitGo account (the default US provider): verify once (Aidi sends the details to BitGo, which
// decides), then wire details with the customer's memo, dollars ↔ USDC, and saved US banks for dollars out (Send).
interface C { kind?: string; kyb?: Record<string, any> | null; started: boolean; status: string | null; kyc_status: string | null; kyc_note: string | null; ssn_last4: string | null; open: boolean
  deposit: { bank_name?: string; routing?: string; account?: string; beneficiary?: string; bank_address?: string } | null; memo: string | null; banks: { id: string; label: string | null; usable_from: string }[] }
const props = defineProps<{ api: string; c: C; usd: number; usdc: number; staff?: boolean; preview?: boolean }>()
const emit = defineEmits<{ (e: 'changed'): void }>()
const busy = ref(''), msg = ref(''), ok = ref(''), adding = ref(false)
const k = reactive({ first: '', middle: '', last: '', birthdate: '', phone: '', occupation: '', citizenship: 'US', residence: 'US', tax_id: '', pep: false, street: '', city: '', state: '', zip: '' })
const f = reactive({ owner: '', bank: '', routing: '', account: '', type: 'checking', street: '', city: '', state: '', zip: '', code: '' })
const cv = reactive({ side: 'buy' as 'buy' | 'sell', amount: '' as string | number })
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.'
async function act(action: string, body: Record<string, unknown> = {}) {
  if (props.preview) { msg.value = 'Preview only.'; return null }
  busy.value = action; msg.value = ''; ok.value = ''
  try { const r = await $fetch<Record<string, any>>(props.api, { method: 'POST', body: { action, ...body } }); emit('changed'); return r } catch (e) { msg.value = err(e); return null } finally { busy.value = '' }
}
const kycReady = computed(() => !!(k.first && k.last && k.birthdate && k.phone && k.occupation && k.citizenship && k.street && k.city && k.state && k.zip && (k.citizenship !== 'US' || k.tax_id.replace(/\D/g, '').length === 9)))
async function sendKyc() { const r = await act('caas_kyc', { ...k }); if (r) { ok.value = 'Sent. Most checks finish within a working day.'; k.tax_id = '' } }
async function convert() {
  const amt = Number(cv.amount); if (!(amt > 0)) return
  if (!await askConfirm((cv.side === 'buy' ? 'Change $' + amt.toLocaleString('en-US') + ' into USDC' : 'Change ' + amt.toLocaleString('en-US') + ' USDC into dollars') + ' at the market price now?')) return
  const r = await act('caas_convert', { side: cv.side, amount: amt }); if (r) { ok.value = 'Done. It shows in your balance within a minute.'; cv.amount = '' }
}
async function addBank() { const r = await act('caas_bank_add', { ...f }); if (r) { ok.value = 'Bank saved. It is checked (usually within 2 working days); you can send to it from ' + new Date(r.usable_from).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' (Send → choose the bank).'; adding.value = false; Object.assign(f, { owner: '', bank: '', routing: '', account: '', street: '', city: '', state: '', zip: '', code: '' }) } }
const copy = async (v?: string | null, what = 'It') => { if (v) try { await navigator.clipboard.writeText(v); ok.value = what + ' copied.' } catch { /* select and copy by hand */ } }
const grp = (n?: string) => String(n ?? '').replace(/(\d{4})(?=\d)/g, '$1 ')
const bankName = (l: string | null) => String(l ?? '').replace(/^Bank /, '')
const ini = (l: string | null) => bankName(l).replace(/[^A-Za-z ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join('')
const copyAll = () => copy(['Bank: ' + (props.c.deposit?.bank_name ?? ''), 'Routing: ' + (props.c.deposit?.routing ?? ''), 'Account: ' + (props.c.deposit?.account ?? ''), 'Name: ' + (props.c.deposit?.beneficiary ?? ''), 'Memo / reference: ' + (props.c.memo ?? '')].join('\n'), 'Wire details')
const COUNTRIES: [string, string][] = [['US', 'United States'], ['NG', 'Nigeria'], ['GB', 'United Kingdom'], ['CA', 'Canada'], ['GH', 'Ghana'], ['KE', 'Kenya'], ['ZA', 'South Africa'], ['IN', 'India'], ['DE', 'Germany'], ['FR', 'France']]
const taxShown = computed(() => { const d = k.tax_id.replace(/\D/g, '').slice(0, 9); return d.length > 5 ? d.slice(0, 3) + '-' + d.slice(3, 5) + '-' + d.slice(5) : d.length > 3 ? d.slice(0, 3) + '-' + d.slice(3) : d })
const total = computed(() => props.usd + props.usdc)
const state = computed(() => (props.c.open ? 'on' : props.c.kyc_status === 'declined' ? 'bad' : props.c.kyc_status ? 'wait' : 'off'))
const usdFmt = (v: number) => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const KYC: Record<string, string> = { initiating: 'Details sent', 'in review': 'Your details are being checked', 'awaiting document upload': 'A document is needed', 'awaiting signature': 'A signature is needed', approved: 'Approved', declined: 'Not approved' }
</script>
<template>
  <section class="bg">
    <!-- A business: company verification (KybForm) until the account opens -->
    <KybForm v-if="c.kind === 'business' && !c.open && c.kyb" :api="api" upload="/api/w/kyb-doc" :kyb="{ started: false, ...c.kyb, status: c.kyc_status }" :staff="staff" :preview="preview" @changed="emit('changed')" />
    <!-- Not set up: confirm identity -->
    <div v-else-if="state === 'off'" class="vf">
      <div class="side">
        <span class="shd"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></svg></span>
        <h3>Open your US account</h3>
        <p>Your own US account, held in your name by a regulated custodian. Dollars in by wire, USDC, and sending to your bank.</p>
        <ul><li><b>In your name</b><span>A regulated custodian holds it for you. Aidi never holds your money.</span></li><li><b>Sent straight to the custodian</b><span>Aidi keeps only the last four digits of your SSN or ITIN.</span></li><li><b>About a working day</b><span>We tell you as soon as your account opens.</span></li></ul>
      </div>
      <div v-if="staff" class="frm"><p class="sub">The client has not sent their details yet.</p></div>
      <div v-else class="frm">
        <div class="sec"><span class="n">1</span><b>About you</b></div>
        <div class="g3"><label class="fl"><small>First name</small><input v-model="k.first" autocomplete="given-name"></label><label class="fl"><small>Middle name <i>(optional)</i></small><input v-model="k.middle" autocomplete="additional-name"></label><label class="fl"><small>Last name</small><input v-model="k.last" autocomplete="family-name"></label></div>
        <div class="g3"><label class="fl"><small>Date of birth</small><input v-model="k.birthdate" type="date" autocomplete="bday"></label><label class="fl"><small>Phone</small><input v-model="k.phone" type="tel" placeholder="+1 555 000 0000" autocomplete="tel"></label><label class="fl"><small>Occupation</small><input v-model="k.occupation" placeholder="e.g. Founder"></label></div>
        <div class="sec"><span class="n">2</span><b>Where you live</b></div>
        <label class="fl"><small>Home address</small><input v-model="k.street" autocomplete="address-line1"></label>
        <div class="g3"><label class="fl"><small>City</small><input v-model="k.city" autocomplete="address-level2"></label><label class="fl"><small>State</small><input v-model="k.state" maxlength="30" autocomplete="address-level1"></label><label class="fl"><small>ZIP</small><input v-model="k.zip" inputmode="numeric" autocomplete="postal-code"></label></div>
        <div class="g2"><label class="fl"><small>Citizenship</small><select v-model="k.citizenship"><option v-for="[c, n] in COUNTRIES" :key="c" :value="c">{{ n }}</option></select></label><label class="fl"><small>Country you live in</small><select v-model="k.residence"><option v-for="[c, n] in COUNTRIES" :key="c" :value="c">{{ n }}</option></select></label></div>
        <div class="sec"><span class="n">3</span><b>Tax ID</b></div>
        <div class="g2"><label class="fl"><small>{{ k.citizenship === 'US' ? 'Social Security number' : 'SSN or ITIN (if you have one)' }}</small><span class="lk2"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="5" y="11" width="14" height="9" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg><input :value="taxShown" inputmode="numeric" autocomplete="off" placeholder="000-00-0000" @input="k.tax_id = ($event.target as HTMLInputElement).value"></span></label>
          <div class="fl"><small>Do you hold, or have you held, a senior public role? (or are close family of someone who has)</small><div class="yn"><button type="button" :class="{ on: !k.pep }" @click="k.pep = false">No</button><button type="button" :class="{ on: k.pep }" @click="k.pep = true">Yes</button></div></div></div>
        <div class="ft"><button class="btn" type="button" :disabled="!!busy || !kycReady" @click="sendKyc">{{ busy === 'caas_kyc' ? 'Sending…' : 'Open my account' }}</button><span class="sub">Check your name matches your ID.</span></div>
      </div>
    </div>

    <!-- Being checked -->
    <div v-else-if="state !== 'on'" class="wt">
      <span class="dot" :class="state" />
      <div><b>{{ state === 'bad' ? 'Your account could not be opened' : KYC[c.kyc_status ?? ''] ?? 'Your details are being checked' }}</b>
        <p class="sub">{{ state === 'bad' ? 'Your adviser will be in touch.' : c.kyc_note || 'Most checks finish within a working day. We tell you as soon as your account opens.' }}<template v-if="c.ssn_last4"> Sent with SSN or ITIN ending {{ c.ssn_last4 }}.</template></p></div>
      <button v-if="state === 'wait' && !staff" class="btn sm secondary" type="button" :disabled="!!busy" @click="act('caas_refresh')">{{ busy === 'caas_refresh' ? 'Checking…' : 'Check again' }}</button>
    </div>

    <!-- Open -->
    <template v-else>
      <div class="hero">
        <div class="tot"><span>US account</span><b>{{ usdFmt(total) }}</b>
          <div class="mix"><span><i class="d" />Dollars {{ usdFmt(usd) }}</span><span><i class="c" />USDC {{ usdc.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }}</span></div>
          <em class="own"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" /></svg>Held in your name by a regulated custodian</em></div>
        <div v-if="!staff" class="cv">
          <div class="seg"><button type="button" :class="{ on: cv.side === 'buy' }" @click="cv.side = 'buy'">Dollars → USDC</button><button type="button" :class="{ on: cv.side === 'sell' }" @click="cv.side = 'sell'">USDC → dollars</button></div>
          <div class="pair">
            <label class="bx1"><small>You change</small><span><em>{{ cv.side === 'buy' ? '$' : '' }}</em><input v-model="cv.amount" type="number" min="1" step="any" placeholder="0" aria-label="Amount"><em>{{ cv.side === 'buy' ? '' : 'USDC' }}</em></span><i>{{ cv.side === 'buy' ? usdFmt(usd) + ' available' : usdc.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' USDC available' }}</i></label>
            <span class="arr">→</span>
            <div class="bx1"><small>You get about</small><span><em>{{ cv.side === 'buy' ? '' : '$' }}</em><b>{{ Number(cv.amount) ? Number(cv.amount).toLocaleString('en-US', { maximumFractionDigits: 2 }) : '0' }}</b><em>{{ cv.side === 'buy' ? 'USDC' : '' }}</em></span><i>At the market price, close to 1 for 1</i></div>
          </div>
          <button class="btn" type="button" :disabled="!!busy || !Number(cv.amount)" @click="convert">{{ busy === 'caas_convert' ? 'Changing…' : 'Change ' + (cv.side === 'buy' ? 'to USDC' : 'to dollars') }}</button>
        </div>
      </div>
      <div class="g2b">
        <div class="wire">
          <div class="wh"><b>Add dollars by wire</b><button v-if="c.deposit?.account" class="cp" type="button" @click="copyAll">Copy all</button></div>
          <template v-if="c.deposit?.account">
            <div class="mm"><div><small>Your memo · put it in every wire's reference</small><b>{{ c.memo }}</b></div><button class="cp" type="button" @click="copy(c.memo, 'Memo')">Copy</button></div>
            <div class="dg">
              <div><small>Routing number</small><b class="mono">{{ c.deposit.routing }}</b><button class="ic" type="button" aria-label="Copy routing number" @click="copy(c.deposit.routing, 'Routing number')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="8" y="8" width="12" height="12" /><path d="M16 8V4H4v12h4" /></svg></button></div>
              <div><small>Account number</small><b class="mono">{{ grp(c.deposit.account) }}</b><button class="ic" type="button" aria-label="Copy account number" @click="copy(c.deposit.account, 'Account number')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="8" y="8" width="12" height="12" /><path d="M16 8V4H4v12h4" /></svg></button></div>
              <div><small>Bank</small><b>{{ c.deposit.bank_name }}</b></div>
              <div><small>Account name</small><b>{{ c.deposit.beneficiary }}</b></div>
            </div>
            <p class="nt">Wires from a US bank usually arrive the same working day. Without the memo, the money cannot be matched to your account.</p>
          </template>
          <p v-else class="sub">Your wire details are being prepared. <button class="lk" type="button" :disabled="!!busy" @click="act('caas_refresh')">Check again</button></p>
        </div>
        <div class="bks">
          <div class="wh"><b>Your banks</b><span class="sub">For sending dollars out</span></div>
          <div v-for="b in c.banks" :key="b.id" class="bk"><span class="av">{{ ini(b.label) }}</span><span class="bx"><b>{{ bankName(b.label) }}</b><em>US dollars</em></span>
            <span class="st" :class="new Date(b.usable_from) > new Date() ? 'wait' : 'on'">{{ new Date(b.usable_from) > new Date() ? 'From ' + new Date(b.usable_from).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'Ready' }}</span></div>
          <p v-if="!c.banks.length && !adding" class="sub">No banks yet.</p>
          <button v-if="!staff && !adding" type="button" class="add" @click="adding = true">+ Add a US bank</button>
          <div v-if="adding" class="fm">
            <input v-model="f.owner" placeholder="Name on the account (yours)" aria-label="Name on the account"><input v-model="f.bank" placeholder="Bank name" aria-label="Bank name">
            <div class="two"><input v-model="f.routing" inputmode="numeric" placeholder="Routing (9 digits)" aria-label="Routing number"><input v-model="f.account" inputmode="numeric" placeholder="Account number" aria-label="Account number"></div>
            <select v-model="f.type" aria-label="Account type"><option value="checking">Checking</option><option value="savings">Savings</option></select>
            <input v-model="f.street" placeholder="Street address" aria-label="Street address">
            <div class="three"><input v-model="f.city" placeholder="City" aria-label="City"><input v-model="f.state" placeholder="State" aria-label="State"><input v-model="f.zip" placeholder="ZIP" aria-label="ZIP"></div>
            <input v-model="f.code" inputmode="numeric" placeholder="Authenticator code" aria-label="Authenticator code">
            <div class="row"><button class="btn sm" type="button" :disabled="!!busy || !f.owner || !f.bank || !f.routing || !f.account || !f.code" @click="addBank">{{ busy === 'caas_bank_add' ? 'Saving…' : 'Save bank' }}</button><button class="lk" type="button" @click="adding = false">Cancel</button></div>
            <p class="sub">The bank must be in your own name. It is checked, usually within 2 working days.</p>
          </div>
          <p class="sub">To send dollars, use <b>Send</b> and choose a bank.</p>
        </div>
      </div>
    </template>
    <p v-if="ok" class="okm">{{ ok }}</p><p v-if="msg" class="error">{{ msg }}</p>
  </section>
</template>
<style scoped>
.bg { display: flex; flex-direction: column; gap: 16px; }
.sub { font-size: 12.5px; color: var(--c-muted); margin: 3px 0 0; } .sub b { color: var(--c-ink); }
.lk { background: none; border: 0; padding: 0; color: var(--c-blue-deep); font: inherit; font-size: 12.5px; cursor: pointer; }
.cp { font: inherit; font-size: 12px; border: 1px solid var(--c-rule-strong); padding: 5px 10px; background: #fff; cursor: pointer; }
/* Verify */
.vf { display: grid; grid-template-columns: 280px minmax(0, 1fr); border: 1px solid var(--c-rule); background: #fff; }
.side { padding: 24px 22px; background: #f7f9fb; border-right: 1px solid var(--c-rule); }
.shd { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: #e6eef6; color: var(--c-blue-deep); } .shd svg { width: 20px; height: 20px; }
.side h3 { margin: 14px 0 6px; font-size: 17px; } .side > p { margin: 0; font-size: 13px; color: var(--c-ink-soft); line-height: 1.5; }
.side ul { list-style: none; padding: 0; margin: 18px 0 0; display: grid; gap: 14px; } .side li b { display: block; font-size: 13px; } .side li span { font-size: 12.5px; color: var(--c-muted); }
.frm { padding: 22px 24px; display: flex; flex-direction: column; gap: 12px; }
.sec { display: flex; align-items: center; gap: 10px; margin-top: 6px; } .sec:first-child { margin-top: 0; } .sec b { font-size: 14px; }
.n { width: 22px; height: 22px; border-radius: 50%; background: var(--c-blue-deep); color: #fff; font-size: 12px; font-weight: 700; display: grid; place-items: center; }
.g3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; } .g2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.fl { display: flex; flex-direction: column; gap: 5px; min-width: 0; } .fl small { font-size: 12px; color: var(--c-ink-soft); } .fl small i { color: var(--c-muted); font-style: normal; }
.fl input, .fl select { border: 1px solid var(--c-rule-strong); padding: 9px 10px; font: inherit; font-size: 13.5px; background: #fff; min-width: 0; height: 38px; }
.lk2 { display: flex; align-items: center; border: 1px solid var(--c-rule-strong); background: #fff; padding-left: 10px; height: 38px; } .lk2 svg { width: 15px; height: 15px; color: var(--c-muted); flex: none; } .lk2 input { border: 0; height: 36px; letter-spacing: .08em; flex: 1; }
.yn { display: flex; border: 1px solid var(--c-rule-strong); width: fit-content; } .yn button { font: inherit; font-size: 13px; padding: 7px 18px; background: #fff; border: 0; cursor: pointer; } .yn button + button { border-left: 1px solid var(--c-rule-strong); } .yn button.on { background: #f3f8fc; color: var(--c-blue-deep); font-weight: 600; }
.ft { display: flex; align-items: center; gap: 14px; padding-top: 14px; border-top: 1px solid var(--c-rule); margin-top: 4px; } .ft .sub { margin: 0; }
/* Waiting */
.wt { display: flex; align-items: center; gap: 14px; border: 1px solid var(--c-rule); background: #fff; padding: 18px 22px; } .wt > div { flex: 1; } .wt b { font-size: 14.5px; }
.dot { width: 10px; height: 10px; border-radius: 50%; background: #c98a1a; flex: none; } .dot.bad { background: #b42318; }
/* Open */
.hero { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); border: 1px solid var(--c-rule); background: #fff; }
.tot { padding: 22px 24px; display: flex; flex-direction: column; gap: 4px; border-right: 1px solid var(--c-rule); } .tot > span { font-size: 12.5px; color: var(--c-muted); } .tot > b { font-size: 32px; font-weight: 600; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }
.mix { display: flex; gap: 16px; flex-wrap: wrap; font-size: 12.5px; color: var(--c-ink-soft); margin-top: 2px; } .mix span { display: flex; align-items: center; gap: 6px; } .mix i { width: 8px; height: 8px; border-radius: 50%; display: inline-block; } .mix i.d { background: var(--c-blue-deep); } .mix i.c { background: #2775ca; opacity: .55; }
.own { margin-top: auto; padding-top: 14px; font-style: normal; font-size: 12px; color: #2e7d4f; display: flex; align-items: center; gap: 6px; } .own svg { width: 14px; height: 14px; }
.cv { padding: 18px 22px; display: flex; flex-direction: column; gap: 12px; }
.seg { display: flex; border: 1px solid var(--c-rule-strong); width: fit-content; } .seg button { font: inherit; font-size: 12.5px; padding: 6px 12px; background: #fff; border: 0; cursor: pointer; } .seg button + button { border-left: 1px solid var(--c-rule-strong); } .seg button.on { background: #f3f8fc; color: var(--c-blue-deep); font-weight: 600; }
.pair { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 10px; align-items: stretch; }
.bx1 { border: 1px solid var(--c-rule-strong); padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; min-width: 0; } .bx1 small { font-size: 11.5px; color: var(--c-muted); } .bx1 > span { display: flex; align-items: baseline; gap: 4px; font-size: 20px; font-weight: 600; } .bx1 em { font-style: normal; font-size: 14px; color: var(--c-muted); font-weight: 500; } .bx1 input { border: 0; outline: 0; font: inherit; font-size: 20px; font-weight: 600; width: 100%; min-width: 0; padding: 0; background: none; } .bx1 i { font-style: normal; font-size: 11.5px; color: var(--c-muted); }
.arr { align-self: center; color: var(--c-muted); font-size: 18px; }
.cv > .btn { align-self: flex-start; }
.g2b { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.wire, .bks { border: 1px solid var(--c-rule); background: #fff; padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; }
.wh { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; } .wh b { font-size: 14.5px; } .wh .sub { margin: 0; }
.mm { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 14px; background: #f3f8fc; border: 1px solid #9dbfdc; } .mm small { display: block; font-size: 11.5px; color: var(--c-ink-soft); } .mm b { font-size: 22px; letter-spacing: .12em; color: var(--c-blue-deep); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.dg { display: grid; grid-template-columns: 1fr 1fr; border-top: 1px solid var(--c-rule); } .dg > div { position: relative; padding: 12px 34px 12px 0; border-bottom: 1px solid var(--c-rule); } .dg > div:nth-child(odd) { padding-right: 34px; } .dg > div:nth-child(even) { padding-left: 16px; border-left: 1px solid var(--c-rule); }
.dg small { display: block; font-size: 11.5px; color: var(--c-muted); } .dg b { font-size: 14px; font-weight: 600; overflow-wrap: anywhere; } .dg b.mono { font-size: 15.5px; letter-spacing: .05em; font-variant-numeric: tabular-nums; }
.ic { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); background: none; border: 0; padding: 4px; color: var(--c-muted); cursor: pointer; } .ic svg { width: 16px; height: 16px; display: block; } .ic:hover { color: var(--c-blue-deep); }
.nt { margin: 0; font-size: 12px; color: var(--c-muted); line-height: 1.5; }
.bk { display: flex; align-items: center; gap: 12px; border: 1px solid var(--c-rule-strong); padding: 12px 14px; }
.av { width: 34px; height: 34px; border-radius: 50%; background: #e6eef6; color: var(--c-blue-deep); display: grid; place-items: center; font-weight: 700; font-size: 12px; flex: none; }
.bx { flex: 1; min-width: 0; display: flex; flex-direction: column; } .bx b { font-size: 13.5px; } .bx em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.st { font-size: 12px; font-weight: 600; } .st.on { color: #2e7d4f; } .st.wait { color: #a5620f; }
.add { border: 1px dashed var(--c-rule-strong); padding: 12px 14px; font: inherit; font-size: 13px; color: var(--c-blue-deep); background: none; cursor: pointer; }
.fm { display: grid; gap: 8px; border: 1px solid var(--c-rule); padding: 14px; } .fm input, .fm select { border: 1px solid var(--c-rule-strong); padding: 9px 10px; font: inherit; font-size: 13px; min-width: 0; background: #fff; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } .three { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 8px; } .row { display: flex; gap: 10px; align-items: center; }
@media (max-width: 860px) { .vf, .hero, .g2b { grid-template-columns: 1fr; } .side { border-right: 0; border-bottom: 1px solid var(--c-rule); } .tot { border-right: 0; border-bottom: 1px solid var(--c-rule); } .g3, .g2 { grid-template-columns: 1fr; } .dg { grid-template-columns: 1fr; } .dg > div:nth-child(even) { padding-left: 0; border-left: 0; } }
</style>
