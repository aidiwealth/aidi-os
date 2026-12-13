<script setup lang="ts">
// Finvry Banking → Investments: brokerage (investment) accounts linked through Plaid, balances only: institution,
// account, balance as of the last market close, and when it was last updated. Only while the Finvry team has switched
// investment accounts on. A new connection belongs to the company on screen (or the main company on the group view).
const props = defineProps<{ entity: string | null; fallback: string | null }>()
// Layout: one total with how it splits (retirement, taxable, crypto), then each brokerage as a block of account rows
// with type, owner and share; per brokerage: count in cash today, refresh, disconnect (behind a menu).
interface A { account_id: string; name: string; balance: number | null; currency?: string; subtype?: string | null }
interface L { id: string; in_cash?: boolean; institution: string | null; status: string; error: string | null; last_sync: string | null; accounts: A[]; entity: string | null; client?: string | null }
const q = computed(() => ({ own: '1', ...(props.entity ? { entity: props.entity } : {}) }))
const { data, refresh } = await useFetch<{ links: L[]; on: boolean }>('/api/brokerages', { query: q, server: false, default: () => ({ links: [], on: false }) })
const busy = ref(''), msg = ref(''), ok = ref('')
const err = (e: unknown, d: string) => (e as { data?: { error?: { message?: string } } }).data?.error?.message ?? d
const money = (n: number | null, c = 'USD') => (n == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(n))
const total = computed(() => (data.value?.links ?? []).flatMap((l) => l.accounts).reduce((s, a) => s + (a.balance ?? 0), 0))
const when = (d: string | null) => (d ? new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'not yet')
function loadScript(): Promise<void> {
  return new Promise((res, rej) => {
    if ((window as unknown as { Plaid?: unknown }).Plaid) return res()
    const s = document.createElement('script'); s.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js'; s.onload = () => res(); s.onerror = () => rej(new Error('load')); document.head.appendChild(s)
  })
}
async function connect() {
  msg.value = ''; ok.value = ''; busy.value = 'new'
  try {
    await loadScript()
    const { link_token } = await $fetch<{ link_token: string }>('/api/brokerages/link-token', { method: 'POST' })
    ;(window as unknown as { Plaid: { create: (o: Record<string, unknown>) => { open: () => void } } }).Plaid.create({
      token: link_token,
      onSuccess: async (public_token: string, meta: { institution?: { name?: string } }) => {
        busy.value = 'new'
        try { await $fetch('/api/brokerages/exchange', { method: 'POST', body: { public_token, institution: meta.institution?.name, entity_id: props.entity ?? props.fallback } }); ok.value = (meta.institution?.name ?? 'Investment account') + ' connected.'; await refresh() }
        catch (e) { msg.value = err(e, 'Could not finish connecting.') } finally { busy.value = '' }
      },
      onExit: () => { busy.value = '' }
    }).open()
  } catch (e) { msg.value = err(e, 'Could not start the connection.'); busy.value = '' }
}
// A brokerage that needs signing in again (its login or security step changed): Plaid's update mode, then a refresh.
async function reconnect(l: L) {
  msg.value = ''; ok.value = ''; busy.value = l.id
  try {
    await loadScript()
    const { link_token } = await $fetch<{ link_token: string }>('/api/brokerages/link-token', { method: 'POST', body: { link: l.id } })
    ;(window as unknown as { Plaid: { create: (o: Record<string, unknown>) => { open: () => void } } }).Plaid.create({
      token: link_token,
      onSuccess: async () => { try { await $fetch('/api/brokerages/' + l.id, { method: 'POST', body: { action: 'sync' } }); ok.value = (l.institution ?? 'The brokerage') + ' is reconnected.'; await refresh() } catch (e) { msg.value = err(e, 'Reconnected, but the refresh did not finish. Try Refresh now.') } finally { busy.value = '' } },
      onExit: () => { busy.value = '' }
    }).open()
  } catch (e) { msg.value = err(e, 'Could not start reconnecting.'); busy.value = '' }
}
const needsLogin = (l: L) => /login|credential|mfa|user action|update mode|ITEM_LOGIN/i.test(l.error ?? '')
// Count a brokerage in Bank & cash's "cash and investments today" (as an uploaded brokerage can be on Finvry).
const emit = defineEmits<{ changed: [] }>()
async function inCash(l: L, on: boolean) { busy.value = l.id; msg.value = ''; try { await $fetch('/api/brokerages/' + l.id, { method: 'POST', body: { action: 'in_cash', on } }); await refresh(); emit('changed') } catch (e) { msg.value = err(e, 'That did not work.') } finally { busy.value = '' } }
// Bank & cash's "+ Add → Connect a brokerage" starts the same connection.
defineExpose({ connect, on: computed(() => !!data.value?.on) })
async function act(l: L, action: 'sync' | 'remove') {
  if (action === 'remove' && !await askConfirm('Disconnect ' + (l.institution ?? 'this investment account') + '?')) return
  msg.value = ''; ok.value = ''; busy.value = l.id
  try { await $fetch('/api/brokerages/' + l.id, { method: 'POST', body: { action } }); await refresh() } catch (e) { msg.value = err(e, 'That did not work.') } finally { busy.value = '' }
}
// Each account's type, from Plaid's subtype, else its name: retirement (401(k), IRA, Roth…), crypto, or taxable.
type Kind = 'retirement' | 'taxable' | 'crypto'
const KIND: Record<Kind, string> = { retirement: 'Retirement', taxable: 'Taxable', crypto: 'Crypto' }
function kindOf(a: A): Kind {
  const t = ((a.subtype ?? '') + ' ' + a.name).toLowerCase()
  if (/crypto/.test(t)) return 'crypto'
  if (/401|403|457|ira|roth|sep|simple|pension|retire|keogh|tsp|529/.test(t)) return 'retirement'
  return 'taxable'
}
const rows = computed(() => (data.value?.links ?? []).flatMap((l) => l.accounts.map((a) => ({ l, a, k: kindOf(a), v: a.balance ?? 0 }))))
const split = computed(() => (['retirement', 'taxable', 'crypto'] as Kind[]).map((k) => ({ k, v: rows.value.filter((r) => r.k === k).reduce((s, r) => s + r.v, 0) })).filter((x) => x.v > 0))
const share = (v: number) => (total.value > 0 ? Math.round((v / total.value) * 1000) / 10 : 0)
const sub = (l: L) => l.accounts.reduce((s, a) => s + (a.balance ?? 0), 0)
const nAcc = computed(() => rows.value.length)
const latest = computed(() => (data.value?.links ?? []).map((l) => l.last_sync).filter(Boolean).sort().pop() ?? null)
const menu = ref('')
// Each brokerage folds to its header; which ones are open is remembered in this browser (all closed at first).
const opened = ref<string[]>([])
onMounted(() => { try { opened.value = JSON.parse(localStorage.getItem('inv_open') || '[]') } catch { /* private mode */ } })
function fold(id: string) { opened.value = opened.value.includes(id) ? opened.value.filter((x) => x !== id) : [...opened.value, id]; try { localStorage.setItem('inv_open', JSON.stringify(opened.value)) } catch { /* private mode */ } }
const short = (n: string) => n.replace(/\s*[·•]{1,2}\s*(\d{3,4})$/, '').trim()
const mask = (n: string) => n.match(/(\d{3,4})$/)?.[1] ?? ''
const initials = (s: string | null) => (s ?? 'B').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
</script>
<template>
  <section v-if="data.on || data.links.length" class="card iv">
    <div class="ih">
      <div><h2>Investments</h2><p class="mut">{{ nAcc ? nAcc + ' account' + (nAcc === 1 ? '' : 's') + ' at ' + data.links.length + ' brokerage' + (data.links.length === 1 ? '' : 's') + ' · ' : '' }}Read-only{{ latest ? ' · updated ' + when(latest) : '' }}</p></div>
      <button v-if="data.on" class="btn secondary sm" type="button" :disabled="busy === 'new'" @click="connect">{{ busy === 'new' ? 'Connecting…' : '+ Connect' }}</button>
    </div>
    <p v-if="ok" class="okm">{{ ok }}</p><p v-if="msg" class="error">{{ msg }}</p>
    <div v-if="data.links.length" class="sum">
      <div class="tot"><span class="tl">Total value</span><b>{{ money(total) }}</b><span class="tl">at the last market close</span></div>
      <div v-if="split.length" class="mix">
        <div class="bar" role="img" :aria-label="split.map((x) => KIND[x.k] + ' ' + share(x.v) + '%').join(', ')"><i v-for="x in split" :key="x.k" :class="x.k" :style="{ width: share(x.v) + '%' }" /></div>
        <div class="lg"><span v-for="x in split" :key="x.k"><i :class="x.k" />{{ KIND[x.k] }} <b>{{ money(x.v) }}</b> <em>{{ share(x.v) }}%</em></span></div>
      </div>
    </div>
    <div v-for="l in data.links" :key="l.id" class="bk">
      <div class="bh" :class="{ shut: !opened.includes(l.id) }">
        <button class="fold" type="button" :aria-expanded="opened.includes(l.id)" @click="fold(l.id)">
          <i class="ch" aria-hidden="true">▸</i><span class="mono">{{ initials(l.institution) }}</span>
          <span class="bn"><b>{{ l.institution ?? 'Brokerage' }}</b><span>{{ l.client ?? l.entity ?? 'Unassigned' }} · {{ l.accounts.length }} account{{ l.accounts.length === 1 ? '' : 's' }} · updated {{ when(l.last_sync) }}</span></span>
        </button>
        <span v-if="l.in_cash" class="tag on">In cash today</span>
        <b class="bs">{{ money(sub(l)) }}</b>
        <div class="mw"><button class="kb" type="button" :aria-expanded="menu === l.id" aria-label="Options" @click="menu = menu === l.id ? '' : l.id">⋯</button>
          <div v-if="menu === l.id" class="mm" @mouseleave="menu = ''">
            <label><input type="checkbox" :checked="!!l.in_cash" :disabled="busy === l.id" @change="inCash(l, ($event.target as HTMLInputElement).checked)"><span><b>Count in cash today</b><em>Adds it to Bank &amp; cash's total</em></span></label>
            <button type="button" :disabled="busy === l.id" @click="menu = ''; act(l, 'sync')">Refresh now</button>
            <button type="button" class="red" :disabled="busy === l.id" @click="menu = ''; act(l, 'remove')">Disconnect</button>
          </div></div>
      </div>
      <div v-if="l.status === 'error'" class="re"><span>{{ needsLogin(l) ? (l.institution ?? 'This brokerage') + ' needs you to sign in again before it can update.' : l.error }}</span><button class="btn sm" type="button" :disabled="busy === l.id" @click="reconnect(l)">{{ busy === l.id ? 'Opening…' : 'Reconnect' }}</button></div>
      <template v-if="opened.includes(l.id)">
      <div v-for="a in l.accounts" :key="a.account_id" class="ar" :class="{ zero: !a.balance }">
        <span class="an">{{ short(a.name) }}<em v-if="mask(a.name)">··{{ mask(a.name) }}</em></span>
        <span class="tag" :class="kindOf(a)">{{ KIND[kindOf(a)] }}</span>
        <span class="sh"><i :style="{ width: share(a.balance ?? 0) + '%' }" /></span>
        <b class="av">{{ money(a.balance, a.currency ?? 'USD') }}</b>
      </div>
      <p v-if="!l.accounts.length" class="mut sm pad">Balances appear once the brokerage has sent them.</p>
      </template>
    </div>
    <p v-if="!data.links.length" class="mut sm">No investment accounts yet. Connect Charles Schwab, Fidelity, Robinhood and others to see their balances here.</p>
    <p v-else-if="rows.some((r) => r.k === 'retirement')" class="ft">Retirement accounts can't be spent without penalties, so leave them out of cash today unless you mean to count them.</p>
  </section>
</template>
<style scoped>
.re { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 12px; margin: 0 0 6px; background: #fff6e6; color: #7a4a06; font-size: 13px; }
.iv { display: flex; flex-direction: column; gap: 14px; }
.ih { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; } .ih h2 { margin: 0 0 2px; font-size: 17px; }
.mut { color: var(--c-muted); margin: 0; font-size: 13px; } .sm { font-size: 12.5px; } .pad { padding: 8px 0; }
.okm { margin: 0; font-size: 13px; color: var(--c-blue-deep); } .error { margin: 0; }
.sum { display: grid; grid-template-columns: minmax(180px, 240px) minmax(0, 1fr); gap: 24px; align-items: center; padding: 16px 18px; background: var(--c-paper-2); }
.tot { display: flex; flex-direction: column; gap: 2px; } .tot b { font-size: 30px; font-weight: 600; color: var(--c-ink); font-variant-numeric: tabular-nums; letter-spacing: -0.01em; line-height: 1.1; } .tl { font-size: 12px; color: var(--c-muted); }
.mix { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.bar { display: flex; height: 10px; background: #e3e8ef; overflow: hidden; } .bar i { display: block; height: 100%; }
.retirement { background: var(--c-navy); } .taxable { background: var(--c-blue-deep); } .crypto { background: #9db8d6; }
.lg { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 12.5px; color: var(--c-muted); } .lg span { display: inline-flex; align-items: center; gap: 6px; } .lg i { width: 8px; height: 8px; display: inline-block; } .lg b { color: var(--c-ink); font-weight: 600; font-variant-numeric: tabular-nums; } .lg em { font-style: normal; }
.bk { border: 1px solid var(--c-line-soft, #e6e8ec); }
.bh { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-bottom: 1px solid var(--c-line-soft, #e6e8ec); }
.bh.shut { border-bottom: 0; }
.fold { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; background: none; border: 0; padding: 0; text-align: left; cursor: pointer; font: inherit; color: inherit; }
.fold:focus-visible { outline: 2px solid var(--c-blue, #3d7fb8); outline-offset: 3px; }
.ch { font-style: normal; font-size: 12px; color: var(--c-muted, #7a8190); transition: transform .15s; width: 10px; }
.fold[aria-expanded="true"] .ch { transform: rotate(90deg); }
.mono { width: 34px; height: 34px; flex: none; display: grid; place-items: center; background: #eef0f6; color: var(--c-navy); font-weight: 700; font-size: 12.5px; }
.bn { display: flex; flex-direction: column; min-width: 0; flex: 1; } .bn b { font-size: 14.5px; color: var(--c-ink); } .bn span { font-size: 12px; color: var(--c-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bs { font-size: 15px; font-variant-numeric: tabular-nums; color: var(--c-ink); }
.tag { font-size: 11px; font-weight: 600; padding: 2px 8px; color: #fff; white-space: nowrap; } .tag.on { background: #e7eef7; color: var(--c-blue-deep); } .tag.crypto { color: var(--c-navy); }
.mw { position: relative; } .kb { background: none; border: 1px solid transparent; width: 30px; height: 30px; font-size: 18px; line-height: 1; color: var(--c-muted); cursor: pointer; } .kb:hover { border-color: var(--c-rule-strong, #d5d9df); color: var(--c-ink); }
.mm { position: absolute; right: 0; top: 34px; z-index: 5; background: #fff; border: 1px solid var(--c-rule-strong, #d5d9df); box-shadow: 0 8px 24px rgba(15, 23, 42, .08); min-width: 240px; display: flex; flex-direction: column; }
.mm label { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; cursor: pointer; border-bottom: 1px solid var(--c-line-soft, #e6e8ec); } .mm label span { display: flex; flex-direction: column; } .mm label b { font-size: 13.5px; color: var(--c-ink); font-weight: 600; } .mm label em { font-style: normal; font-size: 12px; color: var(--c-muted); } .mm input { margin-top: 3px; }
.mm button { text-align: left; background: none; border: 0; padding: 9px 12px; font: inherit; font-size: 13.5px; color: var(--c-ink); cursor: pointer; } .mm button:hover, .mm label:hover { background: var(--c-paper-2); } .mm .red { color: #b42318; }
.ar { display: grid; grid-template-columns: minmax(0, 1fr) 92px minmax(60px, 140px) 110px; align-items: center; gap: 14px; padding: 10px 14px; font-size: 14px; }
.ar + .ar { border-top: 1px solid var(--c-line-soft, #eef0f3); }
.an { color: var(--c-ink); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .an em { font-style: normal; color: var(--c-muted); margin-left: 6px; font-size: 12.5px; }
.ar .tag { justify-self: start; }
.sh { height: 4px; background: #eceff3; } .sh i { display: block; height: 100%; background: var(--c-blue-deep); }
.av { text-align: right; font-variant-numeric: tabular-nums; color: var(--c-ink); }
.ar.zero .an, .ar.zero .av { color: var(--c-muted); font-weight: 400; } .ar.zero .tag { opacity: .55; }
.ft { margin: 0; font-size: 12.5px; color: var(--c-muted); }
@media (max-width: 640px) { .sum { grid-template-columns: 1fr; gap: 14px; } .ar { grid-template-columns: minmax(0, 1fr) auto; } .ar .sh { display: none; } .ar .tag { grid-row: 2; } .bs { display: none; } }
</style>
