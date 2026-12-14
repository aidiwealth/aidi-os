<script setup lang="ts">const BIZ = useNuxtApp().$biz

// Banking's accounts, live and uploaded, as one row of cards. Live accounts (US banks) update on their own; the
// others come from statements, with the latest balance a statement shows. Manage holds the connections (sign in
// again, resync, disconnect) and each uploaded account's statements (add a newer one, delete one, clear the account).
interface Up { id: string; file_name: string | null; file_kind: string; period_start: string | null; period_end: string | null; added: number; read: number; created_at: string }
export interface UpAcc { key: string; label: string; entity_id: string | null; entity: string | null; currency: string; balance: number | null; as_of: string | null; count: number; from: string | null; to: string | null; sheet: boolean; uploads: Up[]
  kind?: 'bank' | 'brokerage'; cash?: number | null; holdings?: number | null; accrued?: number | null; include_holdings?: boolean; valuation_as_of?: string | null; recon?: { months: number; off: { month: string; why: string }[] } | null }
export interface LiveAcc { id: string; item_id: string; name: string; mask: string | null; subtype: string | null; debt?: boolean; currency: string; current: string | null; available: string | null; updated_at: string; institution: string | null; error: string | null; entity_id?: string | null; entity?: string | null }
export interface Skipped { id: string; item_id: string; name: string; mask: string | null; institution: string | null; reason: string; kept_in: string | null; dup_item?: string | null }
export interface LiveData { available?: boolean; manage?: boolean; enabled: boolean; env: string; items: { id: string; institution: string | null; error: string | null; history_from?: string | null; short?: boolean }[]; accounts: LiveAcc[]; companies?: { id: string; name: string }[]; skipped?: Skipped[] }
// brokerOn: Plaid investment accounts are switched on (Platform → Settings), so a brokerage can be connected live.
const props = defineProps<{ live: LiveData | null; uploaded: { accounts: UpAcc[] } | null; group?: boolean; ng?: boolean; entity?: string | null; brokerOn?: boolean }>()
const emit = defineEmits<{ upload: [a: UpAcc | null]; valuation: [a: UpAcc | null]; sheet: []; changed: []; refreshLive: []; brokerage: [] }>()
const { sf } = await useCoScope()
const pl = usePlaidLink(() => emit('changed'), () => props.entity), { busy: plBusy, msg: plMsg, progress } = pl
const show = ref<'all' | 'live' | 'up'>('all'), manage = ref(false), open = ref(''), busy = ref(''), msg = ref(''), addOpen = ref(false)
const SYM: Record<string, string> = { USD: '$', NGN: '₦', GBP: '£', EUR: '€', KES: 'KSh ', GHS: 'GH₵', ZAR: 'R ' }
const fmt = (v: number | string | null, c: string) => (v === null ? '—' : (Number(v) < 0 ? '−' : '') + (SYM[c] ?? c + ' ') + Math.abs(Number(v)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const day = (d: string | null) => (d ? new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '')
const ago = (d: string) => { const m = Math.round((Date.now() - new Date(d).getTime()) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : day(d) }
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Something went wrong. Try again.'
// "GTBank current ··1234" → bank, account, last digits.
const parts = (l: string) => { const mk = l.match(/(?:··|\*{2,}|x{2,}|#)\s*(\d{3,})\s*$/i)?.[1] ?? null, rest = l.replace(/(?:··|\*{2,}|x{2,}|#)\s*\d{3,}\s*$/i, '').trim(), [bank, ...more] = rest.split(/\s+/); return { bank: bank ?? l, name: more.join(' '), mask: mk } }
const live = computed(() => [...(props.live?.accounts ?? [])].sort((a, b) => Number(!!a.debt) - Number(!!b.debt)))
const ups = computed(() => props.uploaded?.accounts ?? [])
const both = computed(() => live.value.length > 0 && ups.value.length > 0)
const count = computed(() => live.value.filter((a) => !a.debt).length + ups.value.length)
const newest = computed(() => live.value.reduce((m, a) => (a.updated_at > m ? a.updated_at : m), ''))
const canConnect = computed(() => !props.ng && !!props.live?.enabled && !!props.live?.manage)
const attention = computed(() => (props.live?.items ?? []).filter((i) => i.error))
const shortItems = computed(() => (props.live?.items ?? []).filter((i) => i.short && !i.error))
async function del(a: UpAcc, u: Up) {
  if (!await askConfirm('Its ' + u.added + ' payment' + (u.added === 1 ? '' : 's') + ' are removed from ' + a.label + '.', { title: 'Delete this statement?', ok: 'Delete', danger: true })) return
  busy.value = u.id; msg.value = ''
  try { await sf('/api/treasury/uploads/' + u.id, { method: 'DELETE' }); emit('changed') } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
async function clear(a: UpAcc) {
  if (!await askConfirm('All ' + a.count.toLocaleString('en-US') + ' payments and statements are removed.', { title: 'Clear ' + a.label + '?', ok: 'Clear account', danger: true })) return
  busy.value = a.key; msg.value = ''
  try { await sf('/api/treasury/accounts/clear', { method: 'POST', body: { label: a.label, entity_id: a.entity_id } }); emit('changed') } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
// History length is fixed when a bank is first connected: connecting it again brings in two years.
async function twoYears(it: { id: string; institution: string | null }) {
  if (!await askConfirm('Sign in to ' + (it.institution ?? 'the bank') + (' again and ' + BIZ + ' brings in two years of payments in place of the current ones. Categories you set are kept.'), { title: 'Get 2 years of history?', ok: 'Continue' })) return
  void pl.connect(it.id)
}
// Brokerage accounts: whether holdings count in the total.
async function setHoldings(a: UpAcc, on: boolean) {
  try { await sf('/api/treasury/account-settings', { method: 'POST', body: { label: a.label, entity_id: a.entity_id, include_holdings: on } }); emit('changed') } catch (e) { msg.value = err(e) }
}
// A live account that belongs to another company in the workspace, or is not the workspace's at all (one bank login
// can reach several companies' accounts).
async function moveAcc(a: LiveAcc, entityId: string) {
  busy.value = a.id; msg.value = ''
  try { await $fetch('/api/plaid/accounts/' + a.id, { method: 'POST', body: { entity_id: entityId } }); emit('changed') } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
async function removeAcc(a: LiveAcc) {
  if (!await askConfirm((a.institution ?? 'The bank') + ' ' + a.name + (a.mask ? ' ··' + a.mask : '') + ' stays connected at the bank, but its balance and payments are left out here. You can use it again from Manage.', { title: 'Take this account out?', ok: 'Take it out', danger: true })) return
  busy.value = a.id; msg.value = ''
  try { await $fetch('/api/plaid/accounts/' + a.id, { method: 'POST', body: { remove: true } }); emit('changed') } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
async function useSkipped(s: Skipped) {
  if (s.reason === 'duplicate' && !await askConfirm('It looks like the same account as one already connected' + (s.kept_in ? ' under ' + s.kept_in : '') + '. Using it too counts its balance and payments twice, unless it really is a different account.', { title: 'Use this account too?', ok: 'Use it' })) return
  busy.value = s.id; msg.value = ''
  try { await $fetch('/api/plaid/skipped/' + s.id, { method: 'POST', body: props.entity ? { entity_id: props.entity } : {} }); emit('changed') } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
const skipped = computed(() => props.live?.skipped ?? [])

// Manage: one card per bank login (a bank connected twice shows as "login 1 of 2"), its accounts inside it, and the
// accounts it skipped as one quiet line; statements grouped by company with the months they cover.
const menu = ref('')
const toggleMenu = (k: string) => { menu.value = menu.value === k ? '' : k }
const closeMenu = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.mw')) menu.value = '' }
onMounted(() => document.addEventListener('click', closeMenu)); onBeforeUnmount(() => document.removeEventListener('click', closeMenu))
const reviewOpen = ref<string[]>([])
const companies = computed(() => props.live?.companies ?? [])
const mainCo = computed(() => companies.value[0]?.id ?? null)
const conns = computed(() => {
  const items = props.live?.items ?? []
  return items.map((it) => {
    const same = items.filter((x) => (x.institution ?? '') === (it.institution ?? ''))
    return { ...it, nth: same.length > 1 ? same.indexOf(it) + 1 : 0, of: same.length, accounts: live.value.filter((a) => a.item_id === it.id), skipped: skipped.value.filter((x) => x.item_id === it.id) }
  })
})
// Where a skipped duplicate is counted: "your other Chase login" when the same bank is connected twice.
function keptWhere(x: Skipped) {
  const k = conns.value.find((c) => c.id === x.dup_item)
  return (k ? (k.of > 1 ? 'your other ' + (k.institution ?? 'bank') + ' login' : 'your ' + (k.institution ?? 'bank') + ' connection') : 'another connection') + (x.kept_in && companies.value.length > 1 ? ' (' + x.kept_in + ')' : '')
}
const masks = (xs: Skipped[]) => xs.map((x) => (x.mask ? '••' + x.mask : x.name)).join(', ')
const liveTotal = computed(() => live.value.length)
// Statement accounts by company, busiest first; the bar shows the months their statements cover.
const MON = (d: string | null) => (d ? new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '')
const span = computed(() => {
  const t = (d: string) => new Date(d.slice(0, 10) + 'T00:00:00Z').getTime(), now = Date.now()
  const froms = ups.value.map((a) => a.from).filter(Boolean) as string[]
  const start = froms.length ? Math.min(...froms.map(t)) : now
  return { start, now, w: Math.max(now - start, 1), t }
})
const bar = (a: UpAcc) => { const s = span.value; if (!a.from || !a.to) return null; return { left: ((s.t(a.from) - s.start) / s.w) * 100 + '%', right: Math.max(0, ((s.now - s.t(a.to)) / s.w) * 100) + '%' } }
const stale = (a: UpAcc) => !!a.to && a.kind !== 'brokerage' && Date.now() - new Date(a.to.slice(0, 10)).getTime() > 62 * 86400000
const upGroups = computed(() => {
  const m = new Map<string, UpAcc[]>()
  for (const a of [...ups.value].sort((x, y) => y.count - x.count)) { const k = a.entity ?? ''; if (!m.has(k)) m.set(k, []); m.get(k)!.push(a) }
  return [...m.entries()].map(([name, accts]) => ({ name, accts, payments: accts.reduce((n, a) => n + a.count, 0), cur: [...new Set(accts.map((a) => SYM[a.currency]?.trim() || a.currency))].join(' · ') }))
})
const brief = (v: number, c: string) => briefMoney(v, c)
const mon = (ym: string) => new Date(ym + '-15T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
function add(k: 'bank' | 'statement' | 'sheet') { addOpen.value = false; if (k === 'bank') void pl.connect(); else if (k === 'sheet') emit('sheet'); else emit('upload', null) }
</script>
<template>
  <section class="ba">
    <header class="top">
      <div class="tl"><h2>Accounts</h2><span v-if="count" class="ct">{{ count }}</span>
        <div v-if="both" class="seg" role="tablist"><button v-for="[k, l] in ([['all', 'All'], ['live', 'Live'], ['up', 'Statements']] as const)" :key="k" type="button" role="tab" :aria-selected="show === k" :class="{ on: show === k }" @click="show = k">{{ l }}</button></div></div>
      <div class="tr">
        <span v-if="newest" class="mut"><i class="dot" />Live · {{ ago(newest) }}</span>
        <button v-if="live.length" class="ic" type="button" title="Refresh balances" aria-label="Refresh balances" @click="emit('refreshLive')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" /></svg></button>
        <button v-if="count || skipped.length" class="lk" type="button" @click="manage = !manage">{{ manage ? 'Done' : 'Manage' }}</button>
        <div class="add"><button class="btn sm secondary" type="button" :aria-expanded="addOpen" :disabled="plBusy" @click="addOpen = !addOpen">{{ plBusy ? 'Opening…' : '+ Add' }}</button>
          <div v-if="addOpen" class="menu" @mouseleave="addOpen = false">
            <button v-if="canConnect" type="button" @click="add('bank')"><b>Connect a US bank</b><span>Live balances and payments</span></button>
            <button type="button" @click="add('statement')"><b>Upload a statement</b><span>Any bank, any format</span></button>
            <button v-if="brokerOn && !ng" type="button" @click="addOpen = false; emit('brokerage')"><b>Connect a brokerage</b><span>Schwab, Fidelity, Robinhood and others: live holdings and balances</span></button>
            <button type="button" @click="addOpen = false; emit('valuation', null)"><b>Brokerage from statements</b><span>No live link: cash plus holdings from month-end valuations</span></button>
            <button type="button" @click="add('sheet')"><b>Link a sheet</b><span>Updates when the sheet changes</span></button>
          </div></div>
      </div>
    </header>

    <div v-if="progress" class="prog" :class="{ done: progress.done && !progress.slow }" role="status" aria-live="polite">
      <div class="pt"><span v-if="!progress.done" class="spin" aria-hidden="true" /><svg v-else-if="!progress.slow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        <span><b>{{ progress.done ? (progress.slow ? progress.banks + ' is still sending payments' : progress.banks + ' is up to date') : 'Updating ' + progress.banks }}</b>
          {{ progress.done ? (progress.slow ? 'They will appear here as they arrive; you can carry on.' : progress.payments.toLocaleString('en-US') + ' payments brought in.') : (progress.payments ? progress.payments.toLocaleString('en-US') + ' payments so far. ' : 'Bringing in balances and payments. ') + 'This can take a few minutes; you can keep working.' }}</span></div>
      <div v-if="!progress.done" class="track"><i /></div>
    </div>
    <div v-if="count || live.length" class="cards">
      <template v-if="show !== 'up'">
        <div v-for="a in live" :key="a.id" class="bc" :class="{ debt: a.debt }">
          <div class="r1"><span class="inst">{{ a.institution ?? 'Bank' }}</span><span class="mask">{{ a.mask ? '•• ' + a.mask : '' }}</span></div>
          <div class="nm" :title="a.name">{{ a.name }}<em v-if="group && a.entity">{{ a.entity }}</em><em v-else-if="a.subtype">{{ a.subtype }}</em></div>
          <div class="bal">{{ a.debt && a.current !== null ? fmt(Math.abs(Number(a.current)), a.currency) : fmt(a.current, a.currency) }}<small v-if="a.debt"> owed</small></div>
          <div class="ft"><span>{{ a.error ? 'Needs attention' : a.available !== null && a.available !== a.current ? (a.debt ? 'Available ' : 'Available ') + fmt(a.available, a.currency) : '' }}</span><span class="tag"><i class="dot" />Live</span></div>
        </div>
      </template>
      <template v-if="show !== 'live'">
        <button v-for="a in ups" :key="a.key" type="button" class="bc st" :title="'Add a newer statement to ' + a.label" @click="emit('upload', a)">
          <div class="r1"><span class="inst">{{ parts(a.label).bank }}</span><span class="mask">{{ parts(a.label).mask ? '•• ' + parts(a.label).mask : a.currency }}</span></div>
          <div class="nm" :title="a.label">{{ parts(a.label).name || 'Account' }}<em v-if="group && a.entity">{{ a.entity }}</em></div>
          <div class="bal">{{ fmt(a.balance, a.currency) }}</div>
          <div class="ft"><span>{{ a.kind === 'brokerage' && a.holdings !== null && a.holdings !== undefined ? brief(a.cash ?? 0, a.currency) + ' cash · ' + brief(a.holdings, a.currency) + ' held' : a.as_of ? day(a.as_of) : day(a.to) }}</span><span class="tag">{{ a.kind === 'brokerage' ? 'Brokerage' : 'Statement' }}</span><span class="plus">+ Statement</span></div>
        </button>
      </template>
    </div>
    <div v-else class="none"><b>No accounts yet</b><span>{{ canConnect ? 'Connect a US bank for live balances, or upload a statement from any bank.' : 'Upload a statement from any bank, or link a sheet.' }}</span>
      <div class="na"><button v-if="canConnect" class="btn" type="button" :disabled="plBusy" @click="pl.connect()">Connect a bank</button><button class="btn" :class="{ secondary: canConnect }" type="button" @click="emit('upload', null)">Upload a statement</button></div></div>

    <p v-if="shortItems.length && !manage" class="hint">{{ shortItems.map((i) => i.institution ?? 'A bank').join(' and ') }} {{ shortItems.length === 1 ? 'shows' : 'show' }} only recent payments. <button class="lk" type="button" @click="manage = true">Get 2 years of history</button></p>
    <p v-if="attention.length && !manage" class="warn">{{ attention.map((i) => (i.institution ?? 'A bank') + ' needs you to sign in again').join(' · ') }}. <button class="lk" type="button" @click="pl.reconnect(attention[0]!.id)">Reconnect</button></p>

    <div v-if="manage" class="mg">
      <section v-if="conns.length" class="ms">
        <div class="msh"><h3>Live bank connections</h3><span class="mut">{{ conns.length }} {{ conns.length === 1 ? 'login' : 'logins' }} · {{ liveTotal }} {{ liveTotal === 1 ? 'account' : 'accounts' }}</span><span class="sp" />
          <button v-if="conns.length > 1" class="lk" type="button" @click="pl.resetAll()">Start over with all</button>
          <button v-if="canConnect" class="lk" type="button" :disabled="plBusy" @click="pl.connect()">+ Connect a bank</button></div>
        <div class="conns">
          <div v-for="c in conns" :key="c.id" class="conn">
            <div class="ch"><span class="mono" aria-hidden="true">{{ (c.institution ?? 'B').slice(0, 1).toUpperCase() }}</span>
              <div class="cti"><b>{{ c.institution ?? 'Bank' }}</b><span>{{ c.history_from ? 'Since ' + day(c.history_from) : 'Connected' }}{{ c.nth ? ' · login ' + c.nth + ' of ' + c.of : '' }}</span></div><span class="sp" />
              <span v-if="c.error" class="cst bad">Needs sign-in</span><span v-else-if="c.short" class="cst warn">Recent payments only</span><span v-else class="cst"><i />Up to date</span>
              <button v-if="c.error" class="btn sm" type="button" @click="pl.reconnect(c.id)">Sign in again</button>
              <div class="mw"><button class="dots" type="button" :aria-expanded="menu === 'c' + c.id" aria-label="Connection options" @click="toggleMenu('c' + c.id)">⋯</button>
                <div v-if="menu === 'c' + c.id" class="menu" role="menu">
                  <button v-if="c.short && !c.error" type="button" @click="menu = ''; twoYears(c)">Get 2 years of history<small>Sign in again; older payments come in</small></button>
                  <button v-if="!c.error" type="button" @click="menu = ''; pl.resync(c.id, c.institution)">Start over<small>Clear its payments and bring them in again</small></button>
                  <button v-else type="button" @click="menu = ''; pl.reconnect(c.id)">Sign in again<small>The bank needs you to reconnect</small></button>
                  <hr><button type="button" @click="menu = ''; pl.disconnect(c.id, c.institution)">Disconnect<small>Keep its payments; stop updating</small></button>
                  <button class="red" type="button" @click="menu = ''; pl.disconnect(c.id, c.institution, true)">Disconnect and delete<small>Remove the connection and its payments</small></button>
                </div></div>
            </div>
            <div v-for="a in c.accounts" :key="a.id" class="ac" :class="{ solo: companies.length < 2 }">
              <div class="an"><b>{{ a.name }}</b><em>{{ a.mask ? '••' + a.mask : a.debt ? 'Card' : '' }}</em></div>
              <div class="abal">{{ a.debt && a.current !== null ? brief(Math.abs(Number(a.current)), a.currency) : a.current === null ? '—' : brief(Number(a.current), a.currency) }}<small v-if="a.debt"> owed</small></div>
              <select v-if="companies.length > 1" class="pill" :class="{ other: a.entity_id && a.entity_id !== mainCo }" :value="a.entity_id ?? ''" :disabled="busy === a.id" :aria-label="'Company for ' + a.name" @change="moveAcc(a, ($event.target as HTMLSelectElement).value)"><option v-for="co in companies" :key="co.id" :value="co.id">{{ co.name }}</option></select>
              <div class="mw"><button class="x" type="button" :aria-label="'Options for ' + a.name" @click="toggleMenu('a' + a.id)">⋯</button>
                <div v-if="menu === 'a' + a.id" class="menu" role="menu"><button class="red" type="button" :disabled="busy === a.id" @click="menu = ''; removeAcc(a)">Take out<small>Not this workspace's: leave its money out</small></button></div></div>
            </div>
            <p v-if="!c.accounts.length && !c.skipped.length" class="none-a">{{ c.error ? 'Sign in again to see its accounts.' : 'No accounts from this login yet.' }}</p>
            <template v-for="grp in [c.skipped.filter((x) => x.reason === 'duplicate'), c.skipped.filter((x) => x.reason !== 'duplicate')]" :key="grp.length + (grp[0]?.reason ?? '')">
              <div v-if="grp.length" class="skip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 7h11M8 12h11M8 17h11M4 7h.01M4 12h.01M4 17h.01" /></svg>
                <span v-if="grp[0]!.reason === 'duplicate' && grp.length === 1"><b>{{ grp[0]!.name }} {{ grp[0]!.mask ? '••' + grp[0]!.mask : '' }}</b> is already counted in {{ keptWhere(grp[0]!) }}</span>
                <span v-else-if="grp[0]!.reason === 'duplicate'"><b>{{ grp.length }} accounts</b> ({{ masks(grp) }}) are already counted in {{ keptWhere(grp[0]!) }}, so they aren't added twice</span>
                <span v-else><b>Taken out:</b> {{ grp.map((x) => x.name + (x.mask ? ' ••' + x.mask : '')).join(', ') }}</span>
                <span class="sp" />
                <button v-if="grp.length === 1" class="lk" type="button" :disabled="busy === grp[0]!.id" @click="useSkipped(grp[0]!)">{{ grp[0]!.reason === 'duplicate' ? "It's a different account" : 'Use it again' }}</button>
                <button v-else class="lk" type="button" @click="reviewOpen = reviewOpen.includes(c.id + grp[0]!.reason) ? reviewOpen.filter((k) => k !== c.id + grp[0]!.reason) : [...reviewOpen, c.id + grp[0]!.reason]">{{ reviewOpen.includes(c.id + grp[0]!.reason) ? 'Hide' : 'Review' }}</button>
              </div>
              <template v-if="grp.length > 1 && reviewOpen.includes(c.id + grp[0]!.reason)">
                <div v-for="x in grp" :key="x.id" class="skip sub"><span>{{ x.name }} {{ x.mask ? '••' + x.mask : '' }}</span><span class="sp" /><button class="lk" type="button" :disabled="busy === x.id" @click="useSkipped(x)">{{ x.reason === 'duplicate' ? "It's a different account" : 'Use it again' }}</button></div>
              </template>
            </template>
          </div>
        </div>
      </section>
      <section v-if="ups.length" class="ms">
        <div class="msh"><h3>From statements</h3><span class="mut">{{ ups.length }} {{ ups.length === 1 ? 'account' : 'accounts' }}</span><span class="sp" /><button class="lk" type="button" @click="emit('upload', null)">+ Upload a statement</button></div>
        <div v-for="g in upGroups" :key="g.name" class="cog">
          <div v-if="upGroups.length > 1 || (group && g.name)" class="coh"><b>{{ g.name || 'Accounts' }}</b><span>{{ g.accts.length }} {{ g.accts.length === 1 ? 'account' : 'accounts' }} · {{ g.cur }}{{ g.payments ? ' · ' + g.payments.toLocaleString('en-US') + ' payments' : '' }}</span></div>
          <div v-for="a in g.accts" :key="a.key" class="acc">
            <button class="srow" type="button" :aria-expanded="open === a.key" @click="open = open === a.key ? '' : a.key">
              <span class="sn"><b>{{ a.label }}</b><span v-if="a.kind === 'brokerage'" class="tg">Brokerage</span><span v-if="a.sheet" class="tg">Sheet</span></span>
              <span class="mut num">{{ a.kind === 'brokerage' && !a.count ? 'Valuations only' : a.count.toLocaleString('en-US') + ' payments' }}</span>
              <span class="cov"><span class="mut" :class="{ warn: stale(a) }">{{ stale(a) ? 'Last statement ' + MON(a.to) : a.kind === 'brokerage' && !a.from ? (a.valuation_as_of ? 'Month-end to ' + MON(a.valuation_as_of) : 'No valuations yet') : a.from && a.to ? MON(a.from) + ' – ' + MON(a.to) : 'No dates yet' }}</span>
                <span v-if="bar(a)" class="bar"><i :style="bar(a)!" /></span></span>
              <span class="num bv">{{ a.balance === null ? '—' : brief(a.balance, a.currency) }}</span>
              <svg :class="{ up: open === a.key }" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6" /></svg></button>
            <div v-if="open === a.key" class="ab">
              <div v-for="u in a.uploads" :key="u.id" class="ur"><span class="fn">{{ u.file_name ?? 'Statement' }}</span><span class="mut">{{ day(u.period_start) }} – {{ day(u.period_end) }}</span><span class="sp" />
                <button class="lk red" type="button" :disabled="busy === u.id" @click="del(a, u)">{{ busy === u.id ? 'Deleting…' : 'Delete' }}</button></div>
              <p v-if="!a.uploads.length && a.count" class="mut ur">Older upload or linked sheet</p>
              <template v-if="a.kind === 'brokerage'">
                <div class="ur"><span class="fn">Month-end valuations</span><span class="mut">{{ a.recon?.months ?? 0 }} month{{ a.recon?.months === 1 ? '' : 's' }}{{ a.valuation_as_of ? ' to ' + day(a.valuation_as_of) : '' }}</span><span class="sp" />
                  <span :class="a.recon?.off.length ? 'bad' : 'good'">{{ !a.recon?.months ? 'None yet' : a.recon.off.length ? new Set(a.recon.off.map((o) => o.month)).size + ' month(s) do not reconcile' : 'Reconciles every month' }}</span></div>
                <p v-for="o in (a.recon?.off ?? []).slice(0, 4)" :key="o.month + o.why" class="mut ur">{{ mon(o.month) }}: {{ o.why }}</p>
                <label class="ur chk"><input type="checkbox" :checked="a.include_holdings !== false" @change="setHoldings(a, ($event.target as HTMLInputElement).checked)"> Count holdings in the total{{ a.accrued ? ' (accrued interest of ' + fmt(a.accrued, a.currency) + ' is not counted)' : '' }}</label>
              </template>
              <div class="aa"><button class="lk" type="button" @click="emit('valuation', a)">{{ a.kind === 'brokerage' ? '+ Upload valuations' : 'This is a brokerage account' }}</button><button class="lk" type="button" @click="emit('upload', a)">+ Upload statement</button><button class="lk red" type="button" :disabled="busy === a.key" @click="clear(a)">{{ busy === a.key ? 'Clearing…' : 'Clear account' }}</button></div>
            </div>
          </div>
        </div>
        <p v-if="ups.some((a) => bar(a))" class="cap">Bars show the months each account's statements cover, up to today.</p>
      </section>
    </div>
    <p v-if="msg || plMsg" class="msg">{{ msg || plMsg }}</p>
  </section>
</template>
<style scoped>
.ba { display: flex; flex-direction: column; gap: 14px; padding: 18px 20px; background: #fff; border: 1px solid var(--c-rule); }
.top { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.tl { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; } .tl h2 { margin: 0; font-size: 16px; font-weight: 600; } .ct { font-size: 12px; color: var(--c-muted); background: var(--c-paper-2); padding: 1px 7px; }
.seg { display: inline-flex; border: 1px solid var(--c-rule); margin-left: 6px; } .seg button { background: none; border: 0; font: inherit; font-size: 12.5px; padding: 4px 11px; color: var(--c-muted); cursor: pointer; } .seg button.on { background: var(--c-navy); color: #fff; }
.tr { display: flex; align-items: center; gap: 12px; } .mut { color: var(--c-muted); font-size: 12.5px; }
.dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #5fa8d3; margin-right: 5px; vertical-align: 1px; }
.ic { width: 30px; height: 30px; display: grid; place-items: center; background: none; border: 1px solid var(--c-rule-strong); color: var(--c-ink-soft); cursor: pointer; } .ic:hover { color: var(--c-navy); } .ic svg { width: 15px; height: 15px; }
.lk { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; color: var(--c-blue-deep); cursor: pointer; white-space: nowrap; } .lk.red { color: var(--c-danger); } .lk:disabled { opacity: .5; cursor: default; }
.btn.sm { height: 30px; padding: 0 12px; font-size: 13px; }
.add { position: relative; } .menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; width: 250px; background: #fff; border: 1px solid var(--c-rule-strong); box-shadow: 0 12px 32px rgba(12, 26, 46, .14); display: flex; flex-direction: column; }
.menu button { display: flex; flex-direction: column; gap: 1px; text-align: left; background: none; border: 0; border-bottom: 1px solid var(--c-rule); padding: 11px 14px; font: inherit; cursor: pointer; } .menu button:last-child { border-bottom: 0; } .menu button:hover { background: var(--c-paper-2); }
.menu b { font-size: 13.5px; font-weight: 500; color: var(--c-ink); } .menu span { font-size: 12px; color: var(--c-muted); }
.cards { display: flex; gap: 12px; overflow-x: auto; padding-bottom: 4px; scrollbar-width: thin; scroll-snap-type: x proximity; }
.bc { position: relative; flex: 0 0 232px; height: 140px; padding: 12px 15px; display: flex; flex-direction: column; color: #fff; overflow: hidden; border: 0; font: inherit; text-align: left; scroll-snap-align: start;
  background: linear-gradient(135deg, #0c1a2e 0%, #183456 100%); }
.bc::after { content: ''; position: absolute; right: -36px; top: -46px; width: 120px; height: 120px; border-radius: 50%; background: rgba(120,170,230,.16); pointer-events: none; }
.bc.debt { background: linear-gradient(135deg, #2b3340 0%, #444e5e 100%); } .bc.st { cursor: pointer; } .bc.st:hover, .bc.st:focus-visible { background: linear-gradient(135deg, #10223b 0%, #1f4470 100%); }
.r1 { display: flex; justify-content: space-between; gap: 8px; font-size: 11px; letter-spacing: .05em; text-transform: uppercase; opacity: .85; } .inst { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .mask { font-variant-numeric: tabular-nums; white-space: nowrap; }
.nm { margin-top: 4px; font-size: 12.5px; opacity: .78; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .nm em { font-style: normal; margin-left: 6px; opacity: .75; }
.bal { margin-top: auto; font-size: 20px; font-weight: 600; letter-spacing: -.01em; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .bal small { font-size: 11px; font-weight: 500; opacity: .75; }
.ft { display: flex; justify-content: space-between; gap: 8px; margin-top: 3px; font-size: 11px; opacity: .72; white-space: nowrap; } .tag { text-transform: uppercase; letter-spacing: .06em; font-size: 10px; } .ft .dot { width: 5px; height: 5px; }
.plus { display: none; } .bc.st:hover .tag, .bc.st:focus-visible .tag { display: none; } .bc.st:hover .plus, .bc.st:focus-visible .plus { display: inline; }
.none { display: flex; flex-direction: column; gap: 4px; padding: 26px; background: var(--c-paper-2); } .none b { font-size: 15px; font-weight: 600; } .none span { font-size: 13.5px; color: var(--c-muted); } .na { display: flex; gap: 8px; margin-top: 10px; }
.prog { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; background: var(--c-paper-2); border: 1px solid var(--c-rule); }
.prog .pt { display: flex; align-items: center; gap: 12px; font-size: 13.5px; color: var(--c-ink-soft); } .prog b { color: var(--c-ink); font-weight: 600; margin-right: 4px; }
.prog svg { width: 18px; height: 18px; color: var(--c-blue-deep); flex: none; }
.spin { width: 16px; height: 16px; flex: none; border: 2px solid var(--c-rule-strong); border-top-color: var(--c-navy); border-radius: 50%; animation: spin .8s linear infinite; } @keyframes spin { to { transform: rotate(360deg); } }
.track { position: relative; height: 3px; overflow: hidden; background: var(--c-rule); } .track i { position: absolute; top: 0; bottom: 0; width: 30%; background: var(--c-navy); animation: slide 1.3s ease-in-out infinite; } @keyframes slide { from { left: -30%; } to { left: 100%; } }
@media (prefers-reduced-motion: reduce) { .spin, .track i { animation: none; } .track i { left: 0; width: 100%; opacity: .4; } }
.warn { margin: 0; font-size: 13px; color: var(--c-danger); } .hint { margin: 0; font-size: 13px; color: var(--c-ink-soft); }
.mg { display: flex; flex-direction: column; border-top: 1px solid var(--c-rule); padding-top: 6px; } .mg h3 { margin: 12px 0 2px; font-size: 11px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--c-muted); }
.row { width: 100%; display: flex; align-items: center; gap: 12px; padding: 10px 0; border: 0; border-bottom: 1px solid var(--c-rule); background: none; font: inherit; text-align: left; } .row b { font-size: 13.5px; font-weight: 600; color: var(--c-ink); } .sp { flex: 1; }
.ah { cursor: pointer; } .ah svg { width: 16px; height: 16px; color: var(--c-muted); transition: transform .15s; } .ah svg.up { transform: rotate(180deg); }
.ab { display: flex; flex-direction: column; gap: 2px; padding: 6px 0 10px; border-bottom: 1px solid var(--c-rule); } .aa { display: flex; gap: 16px; justify-content: flex-end; padding-top: 6px; }
.ur { display: flex; align-items: center; gap: 10px; padding: 4px 0 4px 14px; font-size: 13px; margin: 0; } .ur .fn { color: var(--c-ink); max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.good { font-size: 12.5px; color: var(--c-blue-deep); } .bad { font-size: 12.5px; color: var(--c-danger); } .chk { gap: 8px; color: var(--c-ink-soft); cursor: pointer; } .chk input { margin: 0; }
.msg { margin: 0; font-size: 13px; color: var(--c-ink-soft); }
@media (max-width: 640px) { .tr .mut { display: none; } .bc { flex-basis: 210px; } }
.mg .ms + .ms { margin-top: 22px; } .mg .msh { display: flex; align-items: baseline; gap: 12px; margin: 12px 0 10px; flex-wrap: wrap; } .mg .msh h3 { margin: 0; }
.mg .conns { display: grid; gap: 10px; } .mg .conn { border: 1px solid var(--c-rule); }
.mg .ch { display: flex; align-items: center; gap: 12px; padding: 10px 12px; background: var(--c-paper-3); border-bottom: 1px solid var(--c-rule); flex-wrap: wrap; }
.mg .mono { width: 28px; height: 28px; display: grid; place-items: center; background: var(--c-navy); color: #fff; font-weight: 600; font-size: 13px; flex: none; }
.mg .cti b { display: block; color: var(--c-ink); font-size: 14px; font-weight: 600; line-height: 1.3; } .mg .cti span { font-size: 12.5px; color: var(--c-muted); }
.mg .cst { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--c-blue-deep); background: var(--c-signal-soft); padding: 2px 8px; } .mg .cst i { width: 6px; height: 6px; border-radius: 50%; background: var(--c-sky); }
.mg .cst.warn { color: var(--c-warn); background: rgba(181,71,8,.08); } .mg .cst.bad { color: var(--c-danger); background: rgba(180,35,24,.07); }
.mg .mw { position: relative; }
.mg .dots, .mg .x { width: 30px; height: 30px; display: grid; place-items: center; background: #fff; border: 1px solid var(--c-rule); color: var(--c-ink-soft); cursor: pointer; font-size: 16px; line-height: 1; } .mg .x { border-color: transparent; background: none; color: var(--c-muted); } .mg .x:hover, .mg .dots:hover { color: var(--c-navy); }
.mg .menu { position: absolute; right: 0; top: calc(100% + 4px); background: #fff; border: 1px solid var(--c-rule-strong); box-shadow: 0 12px 28px -12px rgba(12,26,46,.3); min-width: 240px; padding: 6px; z-index: 6; }
.mg .menu button { display: block; width: 100%; text-align: left; background: none; border: 0; font: inherit; padding: 8px 10px; font-size: 13.5px; color: var(--c-ink); cursor: pointer; } .mg .menu button:hover { background: var(--c-paper-2); }
.mg .menu button small { display: block; color: var(--c-muted); font-size: 12px; } .mg .menu hr { border: 0; border-top: 1px solid var(--c-rule); margin: 4px 0; } .mg .menu .red { color: var(--c-danger); }
.mg .ac { display: grid; grid-template-columns: minmax(0, 1fr) 130px 200px 30px; align-items: center; gap: 12px; padding: 9px 12px; border-top: 1px solid var(--c-rule); } .mg .ch + .ac { border-top: 0; }
.mg .ac.solo { grid-template-columns: minmax(0, 1fr) 130px 30px; }
.mg .an { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .mg .an b { color: var(--c-ink); font-weight: 500; font-size: 13.5px; } .mg .an em { font-style: normal; color: var(--c-muted); font-size: 12.5px; margin-left: 8px; }
.mg .abal { text-align: right; font-variant-numeric: tabular-nums; color: var(--c-ink); font-weight: 500; font-size: 13.5px; } .mg .abal small { color: var(--c-muted); font-weight: 400; }
.mg .pill { appearance: none; border: 1px solid rgba(15,17,21,.1); background: #fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%236e737b' stroke-width='2.5'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E") no-repeat right 9px center; font: inherit; font-size: 13px; padding: 5px 26px 5px 10px; width: 100%; color: var(--c-ink); cursor: pointer; }
.mg .pill.other { background-color: var(--c-signal-soft); border-color: transparent; color: var(--c-blue-deep); font-weight: 500; }
.mg .none-a { margin: 0; padding: 10px 12px; font-size: 13px; color: var(--c-muted); }
.mg .skip { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-top: 1px dashed rgba(15,17,21,.1); font-size: 12.5px; color: var(--c-muted); } .mg .skip svg { width: 14px; height: 14px; flex: none; } .mg .skip b { color: var(--c-ink-soft); font-weight: 500; }
.mg .skip.sub { border-top: 1px solid var(--c-rule); padding-left: 36px; }
.mg .cog + .cog { margin-top: 12px; } .mg .coh { display: flex; align-items: baseline; gap: 10px; padding: 8px 0 6px; border-bottom: 1px solid var(--c-rule); flex-wrap: wrap; } .mg .coh b { color: var(--c-ink); font-size: 13.5px; font-weight: 600; } .mg .coh span { font-size: 12px; color: var(--c-muted); }
.mg .srow { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) 130px 190px 110px 16px; gap: 12px; align-items: center; padding: 10px 0; border: 0; border-bottom: 1px solid var(--c-rule); background: none; font: inherit; text-align: left; cursor: pointer; } .mg .srow:hover { background: var(--c-paper-3); }
.mg .srow svg { width: 14px; height: 14px; color: var(--c-muted); transition: transform .15s; } .mg .srow svg.up { transform: rotate(180deg); }
.mg .sn { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .mg .sn b { color: var(--c-ink); font-weight: 500; font-size: 13.5px; } .mg .tg { font-size: 11px; padding: 1px 6px; background: var(--c-paper-2); color: var(--c-muted); margin-left: 8px; }
.mg .num { text-align: right; font-variant-numeric: tabular-nums; } .mg .bv { color: var(--c-ink); font-size: 13.5px; }
.mg .cov { display: flex; flex-direction: column; gap: 4px; min-width: 0; } .mg .cov .mut { font-size: 12px; } .mg .cov .warn { color: var(--c-warn); }
.mg .bar { height: 4px; background: var(--c-paper-2); position: relative; display: block; } .mg .bar i { position: absolute; top: 0; bottom: 0; background: var(--c-sky); }
.mg .cap { font-size: 12px; color: var(--c-muted); margin: 10px 0 0; }
@media (max-width: 720px) { .mg .ac { grid-template-columns: minmax(0, 1fr) auto 30px; } .mg .ac .pill { grid-column: 1 / -1; grid-row: 2; } .mg .ac.solo { grid-template-columns: minmax(0, 1fr) auto 30px; }
  .mg .srow { grid-template-columns: minmax(0, 1fr) auto 16px; } .mg .srow .num:not(.bv), .mg .srow .cov { display: none; } }
</style>
