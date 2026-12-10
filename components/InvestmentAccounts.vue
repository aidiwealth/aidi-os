<script setup lang="ts">
// Finvry Banking → Investments: brokerage (investment) accounts linked through Plaid, balances only: institution,
// account, balance as of the last market close, and when it was last updated. Only while the Finvry team has switched
// investment accounts on. A new connection belongs to the company on screen (or the main company on the group view).
const props = defineProps<{ entity: string | null; fallback: string | null }>()
interface A { account_id: string; name: string; balance: number | null; currency?: string }
interface L { id: string; institution: string | null; status: string; error: string | null; last_sync: string | null; accounts: A[]; entity: string | null }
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
// Bank & cash's "+ Add → Connect a brokerage" starts the same connection.
defineExpose({ connect, on: computed(() => !!data.value?.on) })
async function act(l: L, action: 'sync' | 'remove') {
  if (action === 'remove' && !await askConfirm('Disconnect ' + (l.institution ?? 'this investment account') + '?')) return
  msg.value = ''; ok.value = ''; busy.value = l.id
  try { await $fetch('/api/brokerages/' + l.id, { method: 'POST', body: { action } }); await refresh() } catch (e) { msg.value = err(e, 'That did not work.') } finally { busy.value = '' }
}
</script>
<template>
  <section v-if="data.on || data.links.length" class="card iv">
    <div class="ih"><div><h2>Investments</h2><p class="mut">Brokerage accounts, balances as of the last market close. Read-only: no trades or transfers.</p></div>
      <div class="ir"><b v-if="data.links.length">{{ money(total) }}</b><button v-if="data.on" class="btn secondary" type="button" :disabled="busy === 'new'" @click="connect">{{ busy === 'new' ? 'Connecting…' : 'Connect investment account' }}</button></div></div>
    <p v-if="ok" class="okm">{{ ok }}</p><p v-if="msg" class="error">{{ msg }}</p>
    <div v-for="l in data.links" :key="l.id" class="gp">
      <div class="gt"><b>{{ l.institution ?? 'Brokerage' }}</b><span class="mut">Updated {{ when(l.last_sync) }}<template v-if="l.entity"> · {{ l.entity }}</template></span>
        <span class="ac"><button class="lk" type="button" :disabled="busy === l.id" @click="act(l, 'sync')">Refresh</button><button class="lk red" type="button" :disabled="busy === l.id" @click="act(l, 'remove')">Disconnect</button></span></div>
      <p v-if="l.status === 'error'" class="error sm">{{ l.error }}</p>
      <div v-for="a in l.accounts" :key="a.account_id" class="ar"><span>{{ a.name }}</span><span class="n"><b>{{ money(a.balance, a.currency ?? 'USD') }}</b><em>as of last market close</em></span></div>
      <p v-if="!l.accounts.length" class="mut sm">Balances appear once the brokerage has sent them.</p>
    </div>
    <p v-if="!data.links.length" class="mut sm">No investment accounts yet.</p>
  </section>
</template>
<style scoped>
.iv { display: flex; flex-direction: column; gap: 10px; }
.ih { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; flex-wrap: wrap; } .ih h2 { margin: 0 0 3px; } .ih p { margin: 0; font-size: 13px; }
.ir { display: flex; align-items: center; gap: 14px; } .ir b { font-size: 18px; font-variant-numeric: tabular-nums; }
.gp { border-top: 1px solid var(--c-line-soft); padding-top: 10px; display: flex; flex-direction: column; gap: 4px; }
.gt { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; } .gt .mut { font-size: 12.5px; } .ac { margin-left: auto; display: flex; gap: 14px; }
.ar { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; font-size: 14px; } .ar .n { display: flex; flex-direction: column; align-items: flex-end; } .ar b { font-variant-numeric: tabular-nums; } .ar em { font-style: normal; font-size: 11.5px; color: var(--c-muted); }
.lk { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; color: var(--c-blue-deep); cursor: pointer; } .lk.red { color: var(--c-danger); }
.okm { margin: 0; padding: 8px 12px; background: var(--c-signal-soft); color: var(--c-blue-deep); font-size: 13px; } .error { margin: 0; color: var(--c-danger); font-size: 13px; } .sm { font-size: 12.5px; } .mut { color: var(--c-muted); }
</style>
