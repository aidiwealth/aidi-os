<script setup lang="ts">
// Aidi Business → Banking & Treasury → Money, once the account is open: Overview (balance, accounts, recent activity
// with a detail panel), Transactions, Payees, Statements, and Send. Receive, convert and the account details use the
// wallet panel (StableWallet). Data: /api/money/activity, payees, statements and export (server/utils/biz-money.ts).
// Aidi Business uses /api/money; an Aidi client's own Money pages use /api/w/money (AidiMoney provides it).
const mapi = inject<string>('moneyApi', '/api/money')
interface Item { id: string; at: string; dir: 'in' | 'out'; title: string; sub: string; initials: string; status: string; amount: number; currency: string; payment_id: string | null; memo: string | null; by: string | null; approved_by: string | null; waiting_on_you: boolean; error: string | null }
interface Act { country: 'US' | 'NG'; balance: number; items: Item[]; summary: { series: { d: string; v: number }[]; month_in: number; month_out: number; weeks: { w: string; in: number; out: number }[]; top: { name: string; total: number }[] }; company?: boolean; approve_over: number; statements_to: string | null; approvers: number; can_act: boolean; is_admin: boolean }
const props = defineProps<{ view: Record<string, any>; canMove: boolean }>()
const emit = defineEmits<{ refresh: [] }>()
const tab = ref<'overview' | 'transactions' | 'payees' | 'statements' | 'send'>('overview')
const filter = ref('all'), q = ref(''), sel = ref<string | null>(null), panel = ref(false), busy = ref(''), msg = ref(''), payTo = ref<string | null>(null)
const { data, refresh } = await useFetch<Act>(mapi + '/activity', { key: 'biz-money' + mapi, query: computed(() => ({ filter: tab.value === 'transactions' ? filter.value : 'all', q: tab.value === 'transactions' ? q.value : '', limit: tab.value === 'transactions' ? 200 : 12 })), watch: [filter] })
let qt: ReturnType<typeof setTimeout> | undefined
watch(q, () => { clearTimeout(qt); qt = setTimeout(() => refresh(), 300) })
const us = computed(() => (data.value?.country ?? props.view.country) === 'US')
const money = (v: number, c = 'USD') => (c === 'NGN' ? '₦' + Math.round(v).toLocaleString('en-NG') : '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + (c === 'USDC' || c === 'USDT' ? ' ' + c : '')
const signed = (i: Item) => (i.dir === 'in' ? '+' : '−') + money(i.amount, i.currency === 'USD' ? 'USD' : i.currency)
const dollars = computed(() => Math.floor(data.value?.balance ?? 0)), cents = computed(() => String(Math.round(((data.value?.balance ?? 0) % 1) * 100)).padStart(2, '0'))
const ST: Record<string, [string, string]> = { received: ['Received', 'ok'], paid: ['Paid', 'ok'], processing: ['On its way', 'b'], scheduled: ['Scheduled', 'b'], needs_approval: ['Needs approval', 'w'], failed: ['Failed', 'no'], declined: ['Declined', 'no'], cancelled: ['Cancelled', ''] }
const groups = computed(() => {
  const out: { day: string; items: Item[] }[] = []
  for (const i of data.value?.items ?? []) {
    const d = i.at.slice(0, 10), t = new Date().toISOString().slice(0, 10), y = new Date(Date.now() - 86400_000).toISOString().slice(0, 10)
    const day = d === t ? 'Today' : d === y ? 'Yesterday' : d > t ? 'Scheduled · ' + fmt(d) : fmt(d)
    const g = out.find((x) => x.day === day); if (g) g.items.push(i); else out.push({ day, items: [i] })
  }
  return out
})
const fmt = (d: string) => new Date(d.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const picked = computed(() => (data.value?.items ?? []).find((i) => i.id === sel.value) ?? (data.value?.items ?? []).find((i) => i.waiting_on_you) ?? null)
const empty = computed(() => !!data.value && !data.value.items.length && !(data.value.balance > 0))
// Accounts: each currency held, and treasury plans (Nigeria).
const accounts = computed(() => {
  const by = (props.view.totals?.by ?? {}) as Record<string, number>, a: { k: string; t: string; s: string; v: string }[] = []
  if (us.value) { a.push({ k: '$', t: 'US dollars', s: props.view.wealth ? 'Checking, in your name' : 'Checking, in your company\'s name', v: money(by.USD ?? 0) }); a.push({ k: '◎', t: 'USDC', s: 'Digital dollars', v: money(by.USDC ?? 0) }) }
  else { for (const c of ['USDT', 'USDC']) if (c !== 'USDT' || by.USDT !== undefined) a.push({ k: '◎', t: c, s: 'Digital dollars', v: money(by[c] ?? 0) }); if (by.NGN) a.push({ k: '₦', t: 'Naira', s: 'Ready to convert or send', v: money(by.NGN, 'NGN') }) }
  const plans = ((props.view.treasury?.plans ?? []) as { status: string; principal: number; earned: number | null }[]).filter((p) => p.status === 'active')
  if (plans.length) a.push({ k: '%', t: 'Treasury', s: plans.length + ' plan' + (plans.length === 1 ? '' : 's'), v: money(plans.reduce((s, p) => s + p.principal + (p.earned ?? 0), 0), 'NGN') })
  return a
})
// The balance line: last 90 days.
const spark = computed(() => {
  const s = data.value?.summary.series ?? []; if (s.length < 2) return null
  const vs = s.map((x) => x.v), lo = Math.min(...vs), hi = Math.max(...vs), r = hi - lo || 1
  const pts = s.map((x, i) => [(i / (s.length - 1)) * 600, 84 - ((x.v - lo) / r) * 74])
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0]!.toFixed(1) + ',' + p[1]!.toFixed(1)).join(' ')
  return { line, area: line + ' L600,90 L0,90 Z' }
})
const change = computed(() => (data.value?.summary.month_in ?? 0) - (data.value?.summary.month_out ?? 0))
const weeks = computed(() => { const w = data.value?.summary.weeks ?? [], m = Math.max(1, ...w.flatMap((x) => [x.in, x.out])); return w.map((x) => ({ i: (x.in / m) * 100, o: (x.out / m) * 100 })) })
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.'
async function decide(i: Item, action: 'approve' | 'decline' | 'cancel') {
  if (action !== 'approve' && !await askConfirm(action === 'decline' ? 'Decline this payment to ' + i.title + '?' : 'Cancel this payment to ' + i.title + '?', { ok: action === 'decline' ? 'Decline' : 'Cancel payment', danger: true })) return
  busy.value = i.id; msg.value = ''
  try { await $fetch(mapi, { method: 'POST', body: { action: 'pay_' + action, payment_id: i.payment_id } }); await refresh(); emit('refresh') } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
// Payments over this amount need a second admin (admins can change it).
const lim = ref<number | null>(null)
watch(data, (d) => { if (d) lim.value = d.approve_over }, { immediate: true })
async function saveSettings() {
  busy.value = 'set'; msg.value = ''
  try { await $fetch(mapi, { method: 'POST', body: { action: 'money_settings', approve_over: Number(lim.value ?? 0) } }); await refresh() } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
function send(payee?: string) { payTo.value = payee ?? null; tab.value = 'send' }
function done() { tab.value = 'overview'; refresh(); emit('refresh') }
</script>

<template>
  <div class="bm">
    <div class="hdr">
      <nav class="nav" aria-label="Money">
        <button v-for="[k, l] in [['overview', 'Overview'], ['transactions', 'Transactions'], ['payees', 'Payees'], ['statements', 'Statements']]" :key="k" type="button" :class="{ on: tab === k }" @click="tab = k as never">{{ l }}</button>
      </nav>
      <div v-if="canMove" class="ha"><button type="button" class="btn secondary" @click="panel = !panel">Add money</button><button type="button" class="btn" @click="send()">↗ Send</button></div>
    </div>
    <p v-if="msg" class="error">{{ msg }}</p>
    <section v-if="panel" class="card wp"><div class="wph"><b>Add money, receive, convert</b><button type="button" class="x" aria-label="Close" @click="panel = false">×</button></div><StableWallet :api="mapi" :preview="!canMove" /></section>

    <!-- Overview -->
    <template v-if="tab === 'overview' && data">
      <section v-if="empty" class="card emp">
        <div><span class="cap">Your account is open</span><div class="big">$0<small>.00</small></div><p class="mut">{{ us ? 'Add money by ACH or wire to your account number, or send USDC to your address.' : 'Add naira to convert, or send USDT or USDC to your address.' }} It shows here as soon as it lands.</p>
          <div class="row"><button type="button" class="btn" @click="panel = true">Add money</button><button type="button" class="btn secondary" @click="panel = true">Account details</button></div></div>
        <div class="steps">
          <button type="button" class="stp" @click="panel = true"><i>1</i><span><b>Add money</b><em>{{ us ? 'Wire or ACH from your bank, or USDC' : 'Naira, USDT or USDC' }}</em></span><u>Start →</u></button>
          <button type="button" class="stp" @click="tab = 'payees'"><i>2</i><span><b>Add your first payee</b><em>{{ view.wealth ? 'Family, your own accounts, people you pay often' : 'Vendors, contractors, your payroll provider' }}</em></span><u>Add →</u></button>
          <NuxtLink v-if="!view.wealth" to="/team" class="stp"><i>3</i><span><b>Invite an approver</b><em>A second admin to approve large payments</em></span><u>Invite →</u></NuxtLink>
        </div>
      </section>
      <section v-else class="card hero">
        <div class="hl">
          <div class="r1"><span class="cap">Total balance</span><span class="xs mut">Last 90 days</span></div>
          <div class="big">${{ dollars.toLocaleString('en-US') }}<small>.{{ cents }}</small></div>
          <div class="chg" :class="{ neg: change < 0 }">{{ change < 0 ? '−' : '+' }}{{ money(change) }} this month</div>
          <svg v-if="spark" class="sp" viewBox="0 0 600 90" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="bmg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#4a86b8" stop-opacity=".16" /><stop offset="1" stop-color="#4a86b8" stop-opacity="0" /></linearGradient></defs><path :d="spark.area" fill="url(#bmg)" /><path :d="spark.line" fill="none" stroke="#1c547d" stroke-width="1.6" vector-effect="non-scaling-stroke" /></svg>
        </div>
        <div class="hr"><span class="cap">Accounts</span>
          <div v-for="a in accounts" :key="a.t" class="ac"><span class="lg">{{ a.k }}</span><span><b>{{ a.t }}</b><em>{{ a.s }}</em></span><span class="v">{{ a.v }}</span></div>
        </div>
        <div class="qa">
          <button type="button" :disabled="!canMove" @click="send()"><i>↗</i>Send</button>
          <button type="button" @click="panel = true"><i>↙</i>Receive</button>
          <button type="button" @click="panel = true"><i>⇄</i>Convert</button>
          <button type="button" @click="panel = true"><i>▤</i>Account details</button>
        </div>
      </section>
      <div v-if="!empty" class="sec"><b>Recent transactions</b><button type="button" class="lk" @click="tab = 'transactions'">All transactions →</button></div>
    </template>

    <!-- Transactions -->
    <div v-if="tab === 'transactions'" class="tb">
      <div class="flt"><button v-for="[k, l] in [['all', 'All'], ['in', 'Money in'], ['out', 'Money out'], ['waiting', 'Waiting'], ['coins', us ? 'USDC' : 'Stablecoins']]" :key="k" type="button" :class="{ on: filter === k }" @click="filter = k">{{ l }}</button></div>
      <div class="row"><input v-model="q" class="srch" placeholder="Search payee, memo or amount" aria-label="Search"><button type="button" class="btn secondary" @click="tab = 'statements'">Export</button></div>
    </div>

    <div v-if="(tab === 'overview' && !empty) || tab === 'transactions'" class="tx">
      <section class="card ls">
        <p v-if="!groups.length" class="mut nil">{{ q || filter !== 'all' ? 'Nothing matches.' : 'No transactions yet.' }}</p>
        <template v-for="g in groups" :key="g.day">
          <div class="day">{{ g.day }}</div>
          <button v-for="i in g.items" :key="i.id" type="button" class="ln" :class="{ sel: picked?.id === i.id }" @click="sel = i.id">
            <span class="av">{{ i.initials }}</span><span class="nm"><span>{{ i.title }}</span><em>{{ i.sub }}</em></span>
            <span class="st" :class="ST[i.status]?.[1]"><i />{{ i.waiting_on_you ? 'Needs your approval' : ST[i.status]?.[0] ?? i.status }}</span>
            <span class="amt" :class="{ in: i.dir === 'in' }">{{ signed(i) }}</span>
          </button>
        </template>
      </section>
      <aside v-if="tab === 'overview'" class="card dr">
        <template v-if="picked">
          <div class="t"><span class="av">{{ picked.initials }}</span><span><b>{{ picked.title }}</b><em>{{ picked.sub }}</em></span></div>
          <div class="amtb">{{ signed(picked) }}</div>
          <span class="st" :class="ST[picked.status]?.[1]"><i />{{ ST[picked.status]?.[0] ?? picked.status }}<template v-if="picked.status === 'needs_approval'"> · over {{ money(data?.approve_over ?? 0) }}</template></span>
          <p v-if="picked.error" class="error sm">{{ picked.error }}</p>
          <div v-if="canMove && picked.payment_id && ['needs_approval', 'scheduled'].includes(picked.status)" class="row mt">
            <button v-if="picked.waiting_on_you" type="button" class="btn" :disabled="busy === picked.id" @click="decide(picked, 'approve')">Approve</button>
            <button v-if="picked.waiting_on_you" type="button" class="btn secondary" @click="decide(picked, 'decline')">Decline</button>
            <button v-if="!picked.waiting_on_you" type="button" class="btn secondary" @click="decide(picked, 'cancel')">Cancel payment</button>
          </div>
          <div class="tl">
            <div v-if="picked.by"><i class="d" />{{ picked.dir === 'in' ? 'Received' : 'Created by ' + picked.by }}<span>{{ fmt(picked.at) }}</span></div>
            <div v-if="picked.dir === 'out' && picked.payment_id"><i :class="{ d: !!picked.approved_by || !['needs_approval'].includes(picked.status) }" />{{ picked.approved_by ? 'Approved by ' + picked.approved_by : picked.status === 'needs_approval' ? 'Second approval' : 'No second approval needed' }}<span>{{ picked.status === 'needs_approval' ? 'waiting' : '' }}</span></div>
            <div v-if="picked.dir === 'out'"><i :class="{ d: ['paid'].includes(picked.status) }" />{{ picked.status === 'paid' ? 'Sent' : picked.status === 'processing' ? 'On its way' : picked.status === 'scheduled' ? 'Goes out ' + fmt(picked.at) : 'Sent' }}<span /></div>
            <div v-if="picked.memo"><i class="d" />Memo: {{ picked.memo }}<span /></div>
          </div>
        </template>
        <p v-else class="mut sm">Pick a transaction to see its details.</p>
      </aside>
      <aside v-else class="card dr">
        <span class="cap">This month</span>
        <div class="two"><div><em>Money in</em><b class="in">{{ money(data?.summary.month_in ?? 0) }}</b></div><div><em>Money out</em><b>{{ money(data?.summary.month_out ?? 0) }}</b></div></div>
        <div class="bars" aria-hidden="true"><span v-for="(w, k) in weeks" :key="k"><i :style="{ height: w.i + '%' }" /><i class="o" :style="{ height: w.o + '%' }" /></span></div>
        <span class="xs mut">In and out by week, last 12 weeks</span>
        <div v-if="data?.summary.top.length" class="tl"><span class="cap">Top payees this month</span><div v-for="t in data.summary.top" :key="t.name"><i />{{ t.name }}<span>{{ money(t.total) }}</span></div></div>
        <div v-if="data?.company" class="setb"><span class="cap">Approvals</span>
          <p class="sm">Payments over <template v-if="data?.is_admin"><input v-model.number="lim" type="number" min="0" step="1000" class="li" aria-label="Approval limit"></template><b v-else>{{ money(data?.approve_over ?? 0) }}</b> need a second admin. 0 turns this off.</p>
          <p v-if="!data?.approvers && (data?.approve_over ?? 0) > 0" class="sm warn">No other admin can approve yet. <NuxtLink to="/team">Invite one</NuxtLink>.</p>
          <button v-if="data?.is_admin" type="button" class="btn secondary sm2" :disabled="busy === 'set'" @click="saveSettings">Save</button>
        </div>
      </aside>
    </div>

    <MoneyPayees v-if="tab === 'payees'" :can-move="canMove" @pay="send" />
    <MoneySend v-if="tab === 'send'" :payee="payTo" :balance="data?.balance ?? 0" :approve-over="data?.approve_over ?? 0" :approvers="data?.approvers ?? 0" :fee-pct="Number(view.pricing?.fee ?? 0)" :country="us ? 'US' : 'NG'" @done="done" @cancel="tab = 'overview'" @add-payee="tab = 'payees'" />
    <MoneyStatements v-if="tab === 'statements'" :is-admin="!!data?.is_admin" :statements-to="data?.statements_to ?? ''" @saved="refresh()" />
  </div>
</template>

<style scoped>
.bm { display: flex; flex-direction: column; gap: 14px; }
.hdr { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.nav { display: flex; gap: 4px; } .nav button { font: inherit; font-size: 13px; padding: 7px 13px; border: 1px solid transparent; background: none; color: var(--c-ink-soft); cursor: pointer; } .nav button.on { background: #fff; border-color: var(--c-rule); color: var(--c-navy); font-weight: 500; }
.ha, .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; } .mt { margin-top: 14px; }
.cap { font-size: 11px; text-transform: uppercase; letter-spacing: .07em; color: var(--c-muted); } .xs { font-size: 11.5px; } .sm { font-size: 12.5px; } .mut { color: var(--c-muted); } .sm2 { padding: 6px 12px; font-size: 12.5px; }
.lk { background: none; border: 0; padding: 0; font: inherit; font-size: 12.5px; color: var(--c-blue-deep); cursor: pointer; }
.wp { padding: 16px 18px; } .wph { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; } .x { background: none; border: 0; font-size: 20px; cursor: pointer; color: var(--c-muted); }
.big { font-family: var(--font-serif, Georgia, serif); font-size: 44px; color: var(--c-navy); margin: 6px 0 4px; letter-spacing: -.01em; line-height: 1.1; } .big small { font-size: 24px; color: var(--c-muted); }
.hero { padding: 0; display: grid; grid-template-columns: minmax(0, 1fr) 400px; }
.hl { padding: 22px 24px; border-right: 1px solid var(--c-rule); } .r1 { display: flex; justify-content: space-between; } .chg { font-size: 12.5px; color: #17663a; } .chg.neg { color: var(--c-ink-soft); }
.sp { width: 100%; height: 90px; display: block; margin-top: 8px; }
.hr { padding: 20px 22px; } .ac { display: grid; grid-template-columns: 30px 1fr auto; gap: 12px; align-items: center; padding: 11px 0; border-bottom: 1px solid #f1efea; } .ac:last-child { border: 0; }
.ac b { display: block; font-weight: 500; font-size: 13.5px; } .ac em { font-style: normal; font-size: 11.5px; color: var(--c-muted); } .ac .v { font-family: var(--font-serif, Georgia, serif); font-size: 17px; color: var(--c-navy); }
.lg { width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 600; border: 1px solid var(--c-rule); color: var(--c-navy); }
.qa { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(4, 1fr); border-top: 1px solid var(--c-rule); }
.qa button { font: inherit; font-size: 12.5px; color: var(--c-navy); background: none; border: 0; border-left: 1px solid var(--c-rule); padding: 14px 8px; display: flex; flex-direction: column; align-items: center; gap: 7px; cursor: pointer; } .qa button:first-child { border-left: 0; } .qa button:hover:not(:disabled) { background: #fafaf8; } .qa button:disabled { opacity: .45; cursor: default; }
.qa i { font-style: normal; width: 34px; height: 34px; border-radius: 50%; background: #f3f8fc; border: 1px solid #dbe7f1; display: flex; align-items: center; justify-content: center; color: var(--c-blue-deep); font-size: 15px; }
.sec { display: flex; justify-content: space-between; align-items: center; margin-top: 6px; } .sec b { font-size: 15px; font-weight: 600; }
.tb { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.flt { display: flex; gap: 6px; flex-wrap: wrap; } .flt button { font: inherit; font-size: 12.5px; padding: 6px 11px; border: 1px solid var(--c-rule); background: #fff; color: var(--c-ink-soft); cursor: pointer; } .flt button.on { border-color: #9dbfdc; background: #f3f8fc; color: var(--c-navy); }
.srch { border: 1px solid var(--c-rule); background: #fff; padding: 7px 11px; font: inherit; font-size: 12.5px; width: 240px; }
.tx { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 16px; align-items: start; }
.ls { padding: 0; } .nil { padding: 28px; text-align: center; margin: 0; }
.day { padding: 9px 18px; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--c-muted); background: #fafaf8; border-bottom: 1px solid #efede8; }
.ln { width: 100%; font: inherit; text-align: left; background: #fff; border: 0; border-bottom: 1px solid #f1efea; display: grid; grid-template-columns: 34px minmax(0, 1fr) 160px 130px; gap: 12px; align-items: center; padding: 11px 18px; cursor: pointer; font-size: 13.5px; color: var(--c-ink); }
.ln:hover { background: #fafaf8; } .ln.sel { background: #f3f8fc; }
.av { width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 600; color: var(--c-navy); background: #f1f1ee; flex: none; }
.nm { display: flex; flex-direction: column; min-width: 0; } .nm > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .nm em, .t em { font-style: normal; font-size: 12px; color: var(--c-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.amt { text-align: right; font-variant-numeric: tabular-nums; } .in { color: #17663a; }
.st { font-size: 12px; color: var(--c-muted); display: inline-flex; align-items: center; gap: 6px; } .st i { width: 7px; height: 7px; border-radius: 50%; background: #c9cdd3; flex: none; }
.st.ok i { background: #1f8a4c; } .st.w i { background: #d18a00; } .st.b i { background: #4a86b8; } .st.no i { background: #c2412d; }
.dr { padding: 20px 22px; display: flex; flex-direction: column; gap: 4px; } .t { display: flex; align-items: center; gap: 12px; } .t > span:last-child { display: flex; flex-direction: column; min-width: 0; } .t b { font-weight: 500; }
.amtb { font-family: var(--font-serif, Georgia, serif); font-size: 32px; color: var(--c-navy); margin: 14px 0 4px; }
.tl { margin-top: 16px; border-top: 1px solid #efede8; padding-top: 12px; display: flex; flex-direction: column; gap: 2px; }
.tl > div { display: grid; grid-template-columns: 14px 1fr auto; gap: 10px; font-size: 12.5px; padding: 5px 0; align-items: center; } .tl > div span { color: var(--c-muted); }
.tl i { width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid #c9cdd3; background: #fff; } .tl i.d { border-color: #9dbfdc; background: #f3f8fc; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; } .two em { display: block; font-style: normal; font-size: 11.5px; color: var(--c-muted); } .two b { font-family: var(--font-serif, Georgia, serif); font-size: 21px; font-weight: 400; color: var(--c-navy); } .two b.in { color: #17663a; }
.bars { display: flex; align-items: flex-end; gap: 4px; height: 44px; margin-top: 14px; } .bars span { flex: 1; display: flex; align-items: flex-end; gap: 1px; height: 100%; } .bars i { flex: 1; background: #dbe7f1; min-height: 2px; } .bars i.o { background: #d5d8dc; }
.setb { margin-top: 16px; border-top: 1px solid #efede8; padding-top: 12px; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; } .setb p { margin: 0; line-height: 1.7; }
.li { width: 110px; font: inherit; font-size: 12.5px; padding: 3px 6px; border: 1px solid var(--c-rule-strong); } .warn { color: #8a5a00; }
.emp { padding: 30px 32px; display: grid; grid-template-columns: 1fr 1fr; gap: 32px; align-items: center; } .emp p { line-height: 1.6; margin: 6px 0 16px; }
.steps { display: flex; flex-direction: column; gap: 10px; }
.stp { font: inherit; text-align: left; display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--c-rule); background: #fff; cursor: pointer; color: var(--c-ink); text-decoration: none; } .stp:hover { background: #fafaf8; }
.stp i { font-style: normal; width: 32px; height: 32px; border-radius: 50%; background: #f3f8fc; border: 1px solid #dbe7f1; display: flex; align-items: center; justify-content: center; color: var(--c-blue-deep); flex: none; }
.stp span { flex: 1; display: flex; flex-direction: column; } .stp b { font-weight: 500; } .stp em { font-style: normal; font-size: 11.5px; color: var(--c-muted); } .stp u { text-decoration: none; font-size: 12.5px; color: var(--c-blue-deep); }
@media (max-width: 960px) { .hero, .tx, .emp { grid-template-columns: 1fr; } .hl { border-right: 0; border-bottom: 1px solid var(--c-rule); } .ln { grid-template-columns: 34px minmax(0, 1fr) 110px; } .ln .st { display: none; } .srch { width: 100%; } }
</style>
