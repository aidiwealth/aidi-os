<script setup lang="ts">
// Brokerages connected through Plaid (Robinhood, Schwab, Fidelity, Vanguard…): their positions and cash appear in
// Investments & AUM and refresh every weekday after the close. Choose who owns the account before connecting.
const props = defineProps<{ entities: { id: string; name: string }[]; clients: { id: string; name: string }[] }>()
const emit = defineEmits<{ changed: [] }>()
interface L { id: string; institution: string | null; status: string; error: string | null; last_sync: string | null; positions: number; entity: string | null; client: string | null }
const { data, refresh } = await useFetch<{ links: L[]; plaid: boolean; on: boolean }>('/api/brokerages', { default: () => ({ links: [], plaid: false, on: false }) })
const owner = ref(''), busy = ref(''), msg = ref(''), ok = ref('')
const err = (e: unknown, d: string) => (e as { data?: { error?: { message?: string } } }).data?.error?.message ?? d
function loadScript(): Promise<void> {
  return new Promise((res, rej) => {
    if ((window as unknown as { Plaid?: unknown }).Plaid) return res()
    const s = document.createElement('script'); s.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js'; s.onload = () => res(); s.onerror = () => rej(new Error('load')); document.head.appendChild(s)
  })
}
async function connect() {
  msg.value = ''; ok.value = ''
  if (!owner.value) { msg.value = 'Choose who owns the account first.'; return }
  busy.value = 'new'
  try {
    await loadScript()
    const { link_token } = await $fetch<{ link_token: string }>('/api/brokerages/link-token', { method: 'POST' })
    const [kind, id] = owner.value.split(':')
    ;(window as unknown as { Plaid: { create: (o: Record<string, unknown>) => { open: () => void } } }).Plaid.create({
      token: link_token,
      onSuccess: async (public_token: string, meta: { institution?: { name?: string } }) => {
        busy.value = 'new'
        try {
          const r = await $fetch<{ positions: number; note: string | null }>('/api/brokerages/exchange', { method: 'POST', body: { public_token, institution: meta.institution?.name, entity_id: kind === 'e' ? id : null, wm_client_id: kind === 'c' ? id : null } })
          ok.value = r.note ?? (meta.institution?.name ?? 'Brokerage') + ' connected: ' + r.positions + ' line' + (r.positions === 1 ? '' : 's') + ' in Investments & AUM.'
          await refresh(); emit('changed')
        } catch (e) { msg.value = err(e, 'Could not finish connecting.') } finally { busy.value = '' }
      },
      onExit: () => { busy.value = '' }
    }).open()
  } catch (e) { msg.value = err(e, 'Could not start Plaid.'); busy.value = '' }
}
async function act(l: L, action: 'sync' | 'remove') {
  if (action === 'remove' && !await askConfirm('Disconnect ' + (l.institution ?? 'this brokerage') + '? Its lines stay in Investments & AUM, marked sold.')) return
  msg.value = ''; ok.value = ''; busy.value = l.id
  try { await $fetch('/api/brokerages/' + l.id, { method: 'POST', body: { action } }); ok.value = action === 'sync' ? 'Refreshed.' : 'Disconnected.'; await refresh(); emit('changed') }
  catch (e) { msg.value = err(e, 'That did not work.') } finally { busy.value = '' }
}
const when = (d: string | null) => (d ? new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'not yet')
</script>
<template>
  <section class="bk">
    <div class="bh"><div><h3>Brokerages</h3><p>Connect a brokerage and its positions and cash come in here, refreshed every weekday after the close. Bank accounts stay in Banking.</p></div>
      <div v-if="data.on" class="cn"><select v-model="owner" aria-label="Owner"><option value="">Who owns it?</option><optgroup label="Wealth clients"><option v-for="c in props.clients" :key="c.id" :value="'c:' + c.id">{{ c.name }}</option></optgroup><optgroup label="Companies"><option v-for="e in props.entities" :key="e.id" :value="'e:' + e.id">{{ e.name }}</option></optgroup></select>
        <button class="btn" type="button" :disabled="busy === 'new'" @click="connect">{{ busy === 'new' ? 'Connecting…' : 'Connect a brokerage' }}</button></div>
      <p v-else class="mut">{{ data.plaid ? 'Brokerage accounts are switched off. Turn them on in Platform → Settings.' : 'Plaid is not set up on this server.' }}</p></div>
    <p v-if="ok" class="okm">{{ ok }}</p><p v-if="msg" class="error">{{ msg }}</p>
    <div v-if="data.links.length" class="ls">
      <div v-for="l in data.links" :key="l.id" class="li">
        <span><b>{{ l.institution ?? 'Brokerage' }}</b><em>{{ l.client ?? l.entity ?? '—' }} · {{ l.positions }} line{{ l.positions === 1 ? '' : 's' }} · updated {{ when(l.last_sync) }}</em><em v-if="l.status === 'error'" class="bad">{{ l.error }}</em></span>
        <span class="ac"><button class="lk" type="button" :disabled="busy === l.id" @click="act(l, 'sync')">Refresh</button><button class="lk red" type="button" :disabled="busy === l.id" @click="act(l, 'remove')">Disconnect</button></span>
      </div>
    </div>
  </section>
</template>
<style scoped>
.bk { background: #fff; border: 1px solid var(--c-line-soft); padding: 16px 18px; display: flex; flex-direction: column; gap: 10px; }
.bh { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; flex-wrap: wrap; } .bh h3 { margin: 0 0 3px; font-size: 16px; } .bh p { margin: 0; font-size: 13px; color: var(--c-muted); max-width: 560px; }
.cn { display: flex; gap: 8px; align-items: center; } .cn select { font: inherit; font-size: 13.5px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); background: #fff; border-radius: 0; max-width: 240px; }
.ls { display: flex; flex-direction: column; } .li { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-top: 1px solid var(--c-line-soft); align-items: center; }
.li span { display: flex; flex-direction: column; gap: 2px; } .li em { font-style: normal; font-size: 12.5px; color: var(--c-muted); } .li em.bad { color: var(--c-danger); }
.ac { flex-direction: row !important; gap: 14px !important; } .lk { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; color: var(--c-blue-deep); cursor: pointer; } .lk.red { color: var(--c-danger); }
.okm { margin: 0; padding: 8px 12px; background: var(--c-signal-soft); color: var(--c-blue-deep); font-size: 13px; } .error { margin: 0; color: var(--c-danger); font-size: 13px; } .mut { color: var(--c-muted); font-size: 13px; }
</style>
