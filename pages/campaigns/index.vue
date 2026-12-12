<script setup lang="ts">
// Campaigns: marketing emails built in the same editor as LP reports, sent to audiences across the group, with
// delivery, opens, clicks, bounces, spam reports and unsubscribes per campaign, and the sending health that keeps
// the domain off block lists.
useHead({ title: 'Campaigns' })
interface C { id: string; title: string; status: string; send_state: string | null; created_at: string; sent_at: string | null; sent_to: string[] | null; sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; failed: number; unsubscribed: number }
interface H { sent: number; bounced: number; complained: number; failed: number; unsubscribed: number; bounce_rate: number; complaint_rate: number; state: 'ok' | 'warn' | 'paused'; suppressed: number }
const { data, refresh } = await useFetch<{ campaigns: C[]; health: H }>('/api/campaigns')
const route = useRoute()
const open = ref(String(route.query.open ?? ''))
const pct = (n: number, d: number) => (d ? (Math.round((n / d) * 1000) / 10) + '%' : '—')
const ago = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Something went wrong.'
const msg = ref('')
// new campaign
const nu = reactive({ open: false, title: '', template: 'article', busy: false })
async function create() { nu.busy = true; msg.value = ''; try { const r = await $fetch<{ id: string }>('/api/campaigns', { method: 'POST', body: { title: nu.title, template: nu.template } }); await navigateTo('/campaigns/' + r.id) } catch (e) { msg.value = err(e) } finally { nu.busy = false } }
// one campaign's recipients
interface S { email: string; name: string; sent_at: string; delivery: string | null; first_opened_at: string | null; clicks: number; unsubscribed_at: string | null }
const sends = ref<S[] | null>(null); const flt = ref('all')
async function toggle(id: string) { open.value = open.value === id ? '' : id; sends.value = null; flt.value = 'all'; if (open.value) sends.value = (await $fetch<{ sends: S[] }>('/api/campaigns/' + id)).sends }
onMounted(() => { if (open.value) { const id = open.value; open.value = ''; void toggle(id) } })
const shown = computed(() => (sends.value ?? []).filter((s) => flt.value === 'all' || (flt.value === 'opened' ? !!s.first_opened_at : flt.value === 'clicked' ? s.clicks > 0 : flt.value === 'unsub' ? !!s.unsubscribed_at : s.delivery === flt.value)))
const stateOf = (s: S) => (s.unsubscribed_at ? 'Unsubscribed' : s.delivery === 'bounced' ? 'Bounced' : s.delivery === 'complained' ? 'Marked as spam' : s.delivery === 'failed' ? 'Failed' : s.clicks ? 'Clicked' : s.first_opened_at ? 'Opened' : s.delivery === 'delivered' ? 'Delivered' : s.delivery === 'delayed' ? 'Delayed' : 'Sent')
// do-not-email list
interface X { email: string; reason: string; created_at: string }
const dn = reactive({ open: false, rows: [] as X[], add: '', busy: false, q: '' })
async function openDn() { dn.open = true; dn.rows = (await $fetch<{ rows: X[] }>('/api/campaigns/suppressions')).rows }
async function addDn() { const add = dn.add.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)); if (!add.length) return; dn.busy = true; try { await $fetch('/api/campaigns/suppressions', { method: 'POST', body: { add } }); dn.add = ''; await openDn(); await refresh() } finally { dn.busy = false } }
async function rmDn(e: string) { if (!await askConfirm('Allow campaigns to email ' + e + ' again?')) return; await $fetch('/api/campaigns/suppressions', { method: 'POST', body: { remove: e } }); await openDn(); await refresh() }
const dnShown = computed(() => dn.rows.filter((r) => !dn.q || r.email.includes(dn.q.toLowerCase())))
const REASON: Record<string, string> = { unsubscribed: 'Unsubscribed', bounced: 'Bounced', complained: 'Marked as spam', manual: 'Added by an admin' }
const snd = ref(false)
// Footer links: small website, X and LinkedIn icons centred above the unsubscribe button in every campaign.
const ft = reactive({ open: false, website: '', x: '', linkedin: '', busy: false, msg: '' })
async function openFt() { Object.assign(ft, { open: true, msg: '' }, await $fetch<{ website: string; x: string; linkedin: string }>('/api/campaigns/footer')) }
async function saveFt() { ft.busy = true; ft.msg = ''; try { await $fetch('/api/campaigns/footer', { method: 'POST', body: { website: ft.website, x: ft.x, linkedin: ft.linkedin } }); ft.open = false } catch (e) { ft.msg = err(e) } finally { ft.busy = false } }
// Sending ones refresh themselves until done.
let tm: ReturnType<typeof setInterval> | undefined
onMounted(() => { tm = setInterval(() => { if (data.value?.campaigns.some((c) => c.send_state === 'sending')) void refresh() }, 5000) })
onBeforeUnmount(() => clearInterval(tm))
</script>
<template>
  <section v-if="data">
    <p class="label">Administration</p>
    <div class="hd"><div><h1>Campaigns</h1><p class="lead">Marketing emails to anyone across the group, built in the LP report editor. Separate from LP reports.</p></div>
      <div class="row"><NuxtLink to="/campaigns/contacts" class="btn secondary">Lists &amp; audiences</NuxtLink><button class="btn secondary" @click="snd = true">Sending address</button><button class="btn secondary" @click="openFt">Footer links</button><button class="btn secondary" @click="openDn">Do-not-email list ({{ data.health.suppressed }})</button><button class="btn" @click="nu.open = true">New campaign</button></div></div>
    <p v-if="msg" class="error">{{ msg }}</p>

    <div class="health" :class="data.health.state">
      <div class="hs"><b>{{ data.health.state === 'paused' ? 'Sending paused' : data.health.state === 'warn' ? 'Watch your lists' : 'Sending health: good' }}</b>
        <span>{{ data.health.state === 'paused' ? 'Too many bounces or spam reports in the last 30 days. New campaigns are blocked until the rates fall, to protect your domain.' : data.health.state === 'warn' ? 'Bounces or spam reports are above safe levels. Send only to people who expect your email.' : 'Bounces and spam reports are within safe levels. Bounced and spam-reporting addresses are skipped automatically.' }}</span></div>
      <div class="hm"><span><em>Sent (30 days)</em><b>{{ data.health.sent.toLocaleString() }}</b></span>
        <span :class="{ bad: data.health.bounce_rate >= 0.02 }"><em>Bounce rate</em><b>{{ pct(data.health.bounced, data.health.sent) }}</b><i>keep under 2%</i></span>
        <span :class="{ bad: data.health.complaint_rate >= 0.001 }"><em>Spam reports</em><b>{{ pct(data.health.complained, data.health.sent) }}</b><i>keep under 0.1%</i></span>
        <span><em>Failed</em><b>{{ pct(data.health.failed, data.health.sent) }}</b></span>
        <span><em>Unsubscribed</em><b>{{ pct(data.health.unsubscribed, data.health.sent) }}</b></span></div>
    </div>

    <div class="box"><table v-if="data.campaigns.length"><thead><tr><th>Campaign</th><th class="n">Sent</th><th class="n">Delivered</th><th class="n">Opened</th><th class="n">Clicked</th><th class="n">Bounced</th><th class="n">Spam</th><th class="n">Failed</th><th class="n">Unsub.</th></tr></thead>
      <tbody><template v-for="c in data.campaigns" :key="c.id"><tr class="cr" :class="{ on: open === c.id }">
        <td><NuxtLink :to="'/campaigns/' + c.id" class="t">{{ c.title }}</NuxtLink> <span class="st" :class="c.send_state === 'sending' ? 'go' : c.sent_at ? 'sent' : ''">{{ c.send_state === 'sending' ? 'Sending…' : c.sent_at ? 'Sent ' + ago(c.sent_at) : 'Draft' }}</span>
          <span class="sub">{{ c.sent_to?.length ? c.sent_to.join(', ') : c.sent_at ? '' : 'Created ' + ago(c.created_at) }}<template v-if="c.sent"> · <button class="lk" @click="toggle(c.id)">{{ open === c.id ? 'Hide people' : 'See people' }}</button></template></span></td>
        <td class="n">{{ c.sent || '—' }}</td><td class="n">{{ pct(c.delivered, c.sent) }}</td><td class="n">{{ pct(c.opened, c.sent) }}</td><td class="n">{{ pct(c.clicked, c.sent) }}</td>
        <td class="n" :class="{ bad: c.sent && c.bounced / c.sent >= 0.02 }">{{ pct(c.bounced, c.sent) }}</td><td class="n" :class="{ bad: c.sent && c.complained / c.sent >= 0.001 }">{{ pct(c.complained, c.sent) }}</td><td class="n">{{ pct(c.failed, c.sent) }}</td><td class="n">{{ pct(c.unsubscribed, c.sent) }}</td></tr>
        <tr v-if="open === c.id" class="det"><td colspan="9">
          <div class="fl"><button v-for="[k, l] in [['all', 'Everyone'], ['delivered', 'Delivered'], ['opened', 'Opened'], ['clicked', 'Clicked'], ['bounced', 'Bounced'], ['complained', 'Spam'], ['failed', 'Failed'], ['unsub', 'Unsubscribed']]" :key="k" :class="{ on: flt === k }" @click="flt = k">{{ l }}</button></div>
          <p v-if="!sends" class="mut">Loading…</p>
          <table v-else class="pp"><tbody><tr v-for="s in shown.slice(0, 500)" :key="s.email"><td>{{ s.name }}<em>{{ s.email }}</em></td><td class="mut">{{ stateOf(s) }}</td><td class="mut n">{{ s.clicks ? s.clicks + ' click' + (s.clicks === 1 ? '' : 's') : '' }}</td></tr>
            <tr v-if="!shown.length"><td class="mut" colspan="3">No one here.</td></tr></tbody></table>
          <p v-if="shown.length > 500" class="mut">Showing the first 500 of {{ shown.length }}.</p>
        </td></tr></template></tbody></table>
      <EmptyState v-else icon="updates" title="No campaigns yet" text="Email your Wi-Fi guests, pitch founders, LPs, wealth clients or the whole team, with the same editor as LP reports."><button class="btn" @click="nu.open = true">New campaign</button></EmptyState>
    </div>

    <AppModal :open="nu.open" title="New campaign" @close="nu.open = false">
      <label class="label">Name<input v-model="nu.title" maxlength="200" placeholder="e.g. Aidi Haven December offer" @keydown.enter.prevent="nu.title && create()"></label>
      <div class="tpl"><label :class="{ on: nu.template === 'article' }"><input v-model="nu.template" type="radio" value="article"><b>Article (default)</b><em>Navy header with topic, title and standfirst, and an optional cover picture half on the header; sections; your sign-off; footer with website, X and LinkedIn icons and an unsubscribe button.</em></label>
        <label :class="{ on: nu.template === 'blank' }"><input v-model="nu.template" type="radio" value="blank"><b>Blank</b><em>Same header and footer, empty body.</em></label></div>
      <p class="mut">Next you write it, choose the audience, preview and send.</p>
      <template #foot><button class="btn secondary" @click="nu.open = false">Cancel</button><button class="btn" :disabled="!nu.title || nu.busy" @click="create">Create</button></template>
    </AppModal>
    <AppModal :open="dn.open" title="Do-not-email list" wide @close="dn.open = false">
      <p class="mut">Campaigns never go to these addresses. Bounces, spam reports and unsubscribes are added automatically.</p>
      <div class="ad"><input v-model="dn.add" placeholder="Add emails, separated by commas" @keydown.enter.prevent="addDn"><button class="btn secondary" :disabled="dn.busy" @click="addDn">Add</button></div>
      <input v-model="dn.q" class="sq" placeholder="Search" aria-label="Search">
      <table class="pp"><tbody><tr v-for="r in dnShown.slice(0, 500)" :key="r.email"><td>{{ r.email }}</td><td class="mut">{{ REASON[r.reason] ?? r.reason }}</td><td class="mut">{{ ago(r.created_at) }}</td><td class="n"><button class="lk" @click="rmDn(r.email)">Remove</button></td></tr>
        <tr v-if="!dnShown.length"><td class="mut" colspan="4">No addresses.</td></tr></tbody></table>
    </AppModal>
    <AppModal :open="ft.open" title="Footer links" @close="ft.open = false">
      <p class="mut">Shown as small icons, centred above the unsubscribe button. Leave one empty to hide it.</p>
      <div class="ff"><label class="label">Website<input v-model="ft.website" placeholder="https://theaidigroup.com"></label><label class="label">X<input v-model="ft.x" placeholder="https://x.com/…"></label><label class="label">LinkedIn<input v-model="ft.linkedin" placeholder="https://www.linkedin.com/company/…"></label></div>
      <p v-if="ft.msg" class="error">{{ ft.msg }}</p>
      <template #foot><button class="btn secondary" @click="ft.open = false">Cancel</button><button class="btn" :disabled="ft.busy" @click="saveFt">Save</button></template>
    </AppModal>
    <AppModal :open="snd" title="Sending address" wide @close="snd = false"><ReportSender v-if="snd" /></AppModal>
  </section>
</template>
<style scoped>
.hd { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; } .hd h1 { margin: 0; } .lead { margin: 4px 0 0; color: var(--c-muted); }
.row { display: flex; gap: 8px; flex-wrap: wrap; }
.health { display: flex; justify-content: space-between; gap: 18px; flex-wrap: wrap; padding: 14px 18px; margin-bottom: 14px; background: #eef5ee; border-left: 3px solid #2f7d4f; }
.health.warn { background: #fdf6e6; border-left-color: #c98a12; } .health.paused { background: #fbeceb; border-left-color: #b3261e; }
.hs { display: flex; flex-direction: column; gap: 3px; max-width: 460px; } .hs span { color: var(--c-ink-soft); font-size: 13.5px; }
.hm { display: flex; gap: 22px; flex-wrap: wrap; } .hm span { display: flex; flex-direction: column; } .hm em { font-style: normal; font-size: 12px; color: var(--c-muted); } .hm b { font-size: 18px; font-variant-numeric: tabular-nums; } .hm i { font-style: normal; font-size: 11.5px; color: var(--c-muted); } .hm .bad b { color: #b3261e; }
.box { background: #fff; border: 1px solid var(--c-rule); overflow-x: auto; } table { width: 100%; border-collapse: collapse; } th { text-align: left; font-weight: 400; font-size: 12.5px; color: var(--c-muted); padding: 10px 14px; border-bottom: 1px solid var(--c-rule); white-space: nowrap; }
td { padding: 12px 14px; border-bottom: 1px solid var(--c-rule); vertical-align: top; } .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; } td.bad { color: #b3261e; font-weight: 600; }
.t { font-weight: 600; color: var(--c-ink); text-decoration: none; } .sub { display: block; font-size: 13px; color: var(--c-muted); margin-top: 3px; }
.st { font-size: 12px; padding: 2px 8px; background: var(--c-paper-2); color: var(--c-muted); } .st.sent { color: #2f7d4f; } .st.go { color: var(--c-blue-deep); }
.lk { background: none; border: 0; padding: 0; color: var(--c-blue-deep); cursor: pointer; font: inherit; font-size: 13px; } .lk:hover { text-decoration: underline; }
.det td { background: var(--c-paper-2); } .fl { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; } .fl button { background: #fff; border: 1px solid var(--c-rule); padding: 4px 10px; font: inherit; font-size: 13px; cursor: pointer; } .fl button.on { background: var(--c-ink); color: #fff; border-color: var(--c-ink); }
.pp { background: #fff; } .pp td { padding: 8px 12px; font-size: 13.5px; } .pp em { display: block; font-style: normal; color: var(--c-muted); font-size: 12.5px; }
.mut { color: var(--c-muted); font-size: 13.5px; } label.label { display: flex; flex-direction: column; gap: 6px; } input { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); }
.ad { display: flex; gap: 8px; margin: 10px 0; } .ad input { flex: 1; } .sq { width: 100%; margin-bottom: 8px; box-sizing: border-box; }
.tpl { display: grid; gap: 8px; margin: 12px 0 4px; } .tpl label { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; padding: 10px 12px; border: 1px solid var(--c-rule); cursor: pointer; } .tpl label.on { border-color: var(--c-ink); } .tpl input { grid-row: span 2; margin-top: 3px; } .tpl em { font-style: normal; font-size: 13px; color: var(--c-muted); }
.ff { display: grid; gap: 10px; }
</style>
