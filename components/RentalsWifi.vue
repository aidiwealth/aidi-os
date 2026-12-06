<script setup lang="ts">
// Guests who signed in for Wi-Fi on aidihaven.com: name, email, phone, when and which page. Search, download, and (for
// admins) how long sign-ins are kept and deleting one on request. Kept indefinitely unless an admin sets a period.
interface Row { id: string; created_at: string; name: string; email: string; phone: string; page: string }
interface D { rows: Row[]; total: number; per: number; page: number; week: number; keep_days: number | null; choices: number[]; admin: boolean }
const q = ref(''), page = ref(1)
const qd = ref('')
let t: ReturnType<typeof setTimeout> | undefined
watch(q, (v) => { clearTimeout(t); t = setTimeout(() => { qd.value = v.trim(); page.value = 1 }, 250) })
const { data, refresh } = await useFetch<D>('/api/rentals/wifi', { query: computed(() => ({ q: qd.value || undefined, page: page.value })) })
const msg = ref(''), ok = ref(''), busy = ref('')
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Something went wrong.'
const when = (s: string) => new Date(s).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const keepLabel = (d: number | null) => (d === null ? 'Indefinitely' : d % 365 === 0 ? d / 365 + (d === 365 ? ' year' : ' years') : d % 30 === 0 && d < 365 ? d / 30 + ' months' : d + ' days')
const dl = (f: 'csv' | 'xlsx') => '/api/rentals/wifi?' + new URLSearchParams({ format: f, ...(qd.value ? { q: qd.value } : {}) }).toString()
const pages = computed(() => (data.value ? Math.max(1, Math.ceil(data.value.total / data.value.per)) : 1))
async function setKeep(v: string) {
  const days = v === '' ? null : Number(v)
  msg.value = ''; ok.value = ''
  if (days !== null && !await askConfirm('Sign-ins older than ' + keepLabel(days).toLowerCase() + ' will be deleted now, and from then on as they pass that age. This cannot be undone.', { title: 'Keep sign-ins for ' + keepLabel(days).toLowerCase() + '?', ok: 'Keep for ' + keepLabel(days).toLowerCase(), danger: true })) { await refresh(); return }
  busy.value = 'keep'
  try { const r = await $fetch<{ removed: number }>('/api/rentals/wifi/settings', { method: 'POST', body: { keep_days: days } }); ok.value = days === null ? 'Sign-ins are now kept indefinitely.' : 'Sign-ins are kept for ' + keepLabel(days).toLowerCase() + (r.removed ? '; ' + r.removed + ' older removed.' : '.'); await refresh() }
  catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
async function del(r: Row) {
  if (!await askConfirm(r.name + ' (' + r.email + ') will be removed from this list. This cannot be undone.', { title: 'Delete this sign-in?', ok: 'Delete', danger: true })) return
  busy.value = r.id; msg.value = ''
  try { await $fetch('/api/rentals/wifi/' + r.id, { method: 'DELETE' }); await refresh() } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
</script>
<template>
  <div class="wf">
    <div class="card hd">
      <div class="ht"><h2>Wi-Fi guests</h2><p class="muted">Everyone who signed in on aidihaven.com/freewifi for the Wi-Fi details. {{ data?.total ?? 0 }} in total, {{ data?.week ?? 0 }} this week.</p></div>
      <div class="ha">
        <label v-if="data?.admin" class="keep">Keep sign-ins <select :value="data?.keep_days ?? ''" :disabled="busy === 'keep'" @change="setKeep(($event.target as HTMLSelectElement).value)"><option value="">Indefinitely</option><option v-for="c in data?.choices ?? []" :key="c" :value="c">{{ keepLabel(c) }}</option></select></label>
        <span v-else class="muted keep">Kept {{ keepLabel(data?.keep_days ?? null).toLowerCase() }}</span>
        <details class="dd"><summary class="btn secondary sm">Download</summary><div class="ddm"><a :href="dl('xlsx')">Excel (.xlsx)</a><a :href="dl('csv')">CSV</a></div></details>
      </div>
    </div>
    <p v-if="msg" class="error" role="alert">{{ msg }}</p><p v-if="ok" class="okm" role="status">{{ ok }}</p>
    <div class="card ls">
      <div class="sr"><input v-model="q" type="search" placeholder="Search by name, email or phone" aria-label="Search Wi-Fi guests"></div>
      <div v-if="data?.rows.length" class="scroll"><table class="table">
        <thead><tr><th>Signed in (PT)</th><th>Name</th><th>Email</th><th>Phone</th><th>Page</th><th v-if="data.admin" /></tr></thead>
        <tbody><tr v-for="r in data.rows" :key="r.id"><td class="nw">{{ when(r.created_at) }}</td><td><b>{{ r.name }}</b></td><td><a :href="'mailto:' + r.email">{{ r.email }}</a></td><td class="nw"><a :href="'tel:' + r.phone.replace(/[^\d+]/g, '')">{{ r.phone }}</a></td><td class="muted">/{{ r.page }}</td>
          <td v-if="data.admin" class="n"><button class="link red" type="button" :disabled="busy === r.id" @click="del(r)">Delete</button></td></tr></tbody>
      </table></div>
      <EmptyState v-else icon="users" :title="qd ? 'No guests match' : 'No Wi-Fi sign-ins yet'" :text="qd ? 'Try another name, email or phone.' : 'Guests appear here when they sign in on aidihaven.com/freewifi for the Wi-Fi details.'" />
      <div v-if="pages > 1" class="pg"><button class="btn secondary sm" type="button" :disabled="page <= 1" @click="page--">Previous</button><span class="muted">Page {{ page }} of {{ pages }}</span><button class="btn secondary sm" type="button" :disabled="page >= pages" @click="page++">Next</button></div>
    </div>
  </div>
</template>
<style scoped>
.wf { display: grid; gap: 14px; }
.hd { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; } .hd h2 { margin: 0 0 4px; font-size: 18px; } .hd p { margin: 0; font-size: 13.5px; }
.ha { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.keep { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--c-muted); } .keep select { font: inherit; font-size: 13px; padding: 5px 8px; border: 1px solid var(--c-rule-strong); background: #fff; }
.sr input { width: 100%; max-width: 360px; font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); margin-bottom: 12px; }
.nw { white-space: nowrap; } .n { text-align: right; } .link { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; color: var(--c-blue-deep); cursor: pointer; } .link.red { color: var(--c-danger); }
.pg { display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: 14px; font-size: 13px; }
.okm { margin: 0; color: var(--c-blue-deep); font-size: 13.5px; }
.dd { position: relative; } .dd summary { list-style: none; cursor: pointer; } .dd summary::-webkit-details-marker { display: none; } .ddm { position: absolute; right: 0; top: calc(100% + 4px); background: #fff; border: 1px solid var(--c-rule-strong); box-shadow: 0 12px 28px -12px rgba(12,26,46,.3); z-index: 5; min-width: 160px; display: flex; flex-direction: column; padding: 6px; } .ddm a { padding: 8px 10px; color: var(--c-ink); text-decoration: none; font-size: 13.5px; } .ddm a:hover { background: var(--c-paper-2); }
</style>
