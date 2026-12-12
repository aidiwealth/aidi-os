<script setup lang="ts">
// Guests who signed in for Wi-Fi on aidihaven.com: name, email, phone, when and which page. Search, download, and (for
// admins) how long sign-ins are kept, deleting one on request, and adding past guests by hand or from an Excel/CSV
// sheet (reviewed before anything is saved). Kept indefinitely unless an admin sets a period.
interface Row { id: string; created_at: string; name: string; email: string; phone: string; page: string; marketing_ok?: boolean }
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
// Past guests: one by hand, or a sheet (read on the server, shown here for review, then added).
const PAGE: Record<string, string> = { added: 'Added by hand', import: 'Imported' }
const add = reactive({ open: false, id: '', name: '', email: '', phone: '', at: '', busy: false, msg: '' })
// The date-and-time box works in the browser's own time; it is shown and saved as such.
const localInput = (iso: string) => { const d = new Date(iso); const p = (n: number) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) }
const openAdd = () => Object.assign(add, { open: true, id: '', name: '', email: '', phone: '', at: '', busy: false, msg: '' })
const openEdit = (r: Row) => Object.assign(add, { open: true, id: r.id, name: r.name, email: r.email, phone: r.phone === '—' ? '' : r.phone, at: localInput(r.created_at), busy: false, msg: '' })
async function saveAdd() {
  add.busy = true; add.msg = ''
  try {
    if (add.id) {
      await $fetch('/api/rentals/wifi/' + add.id, { method: 'PATCH', body: { name: add.name, email: add.email, phone: add.phone, at: new Date(add.at || Date.now()).toISOString() } })
      add.open = false; ok.value = add.name + ' updated.'; await refresh(); return
    }
    const r = await $fetch<{ added: number; skipped: number }>('/api/rentals/wifi/add', { method: 'POST', body: { source: 'added', rows: [{ name: add.name, email: add.email, phone: add.phone, at: add.at ? new Date(add.at).toISOString() : null }] } })
    if (!r.added) { add.msg = 'This guest is already listed for that day.'; return }
    add.open = false; ok.value = add.name + ' added.'; await refresh()
  } catch (e) { add.msg = err(e) } finally { add.busy = false }
}
interface In { name: string; email: string; phone: string; at: string | null }
const imp = reactive({ open: false, file: null as File | null, rows: [] as In[], skipped: [] as { line: number; why: string }[], read: false, busy: false, msg: '' })
const openImp = () => Object.assign(imp, { open: true, file: null, rows: [], skipped: [], read: false, busy: false, msg: '' })
async function readSheet(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return
  Object.assign(imp, { file: f, rows: [], skipped: [], read: false, msg: '' })
  if (!/\.(csv|xlsx|txt)$/i.test(f.name)) { imp.msg = 'Use a CSV or Excel (.xlsx) file.'; return }
  imp.busy = true
  try { const fd = new FormData(); fd.append('file', f); const r = await $fetch<{ rows: In[]; skipped: { line: number; why: string }[] }>('/api/rentals/wifi/parse', { method: 'POST', body: fd }); Object.assign(imp, { rows: r.rows, skipped: r.skipped, read: true }); if (!r.rows.length) imp.msg = 'No guests with a valid email were found. The sheet needs at least a name and an email column.' }
  catch (x) { imp.msg = err(x) } finally { imp.busy = false }
}
async function saveImp() {
  imp.busy = true; imp.msg = ''
  try { const r = await $fetch<{ added: number; skipped: number; invalid: number }>('/api/rentals/wifi/add', { method: 'POST', body: { source: 'import', rows: imp.rows } })
    imp.open = false; ok.value = r.added + ' guest' + (r.added === 1 ? '' : 's') + ' added' + (r.skipped ? ', ' + r.skipped + ' already listed' : '') + (r.invalid ? ', ' + r.invalid + ' with details that could not be used' : '') + '.'; await refresh() }
  catch (x) { imp.msg = err(x) } finally { imp.busy = false }
}
const template = 'data:text/csv;charset=utf-8,' + encodeURIComponent('Name,Email,Phone,Date\nAda Okafor,ada@example.com,+1 669 555 0142,2026-11-03\n')
const dayOf = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric' }) : 'Today')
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
        <template v-if="data?.admin"><button class="btn secondary sm" type="button" @click="openImp">Import sheet</button><button class="btn sm" type="button" @click="openAdd">+ Add guest</button></template>
        <details class="dd"><summary class="btn secondary sm">Download</summary><div class="ddm"><a :href="dl('xlsx')">Excel (.xlsx)</a><a :href="dl('csv')">CSV</a></div></details>
      </div>
    </div>
    <p v-if="msg" class="error" role="alert">{{ msg }}</p><p v-if="ok" class="okm" role="status">{{ ok }}</p>
    <div class="card ls">
      <div class="sr"><input v-model="q" type="search" placeholder="Search by name, email or phone" aria-label="Search Wi-Fi guests"></div>
      <div v-if="data?.rows.length" class="scroll"><table class="t" data-nosearch>
        <thead><tr><th>Signed in (PT)</th><th>Name</th><th>Email</th><th>Phone</th><th>Page</th><th title="Agreed to news and offers by email">Emails OK</th><th v-if="data.admin" class="n"><span class="vh">Actions</span></th></tr></thead>
        <tbody><tr v-for="r in data.rows" :key="r.id"><td class="nw">{{ when(r.created_at) }}</td><td class="nm">{{ r.name }}</td><td><a :href="'mailto:' + r.email">{{ r.email }}</a></td><td class="nw"><a :href="'tel:' + r.phone.replace(/[^\d+]/g, '')">{{ r.phone }}</a></td><td class="pgc">{{ PAGE[r.page] ?? '/' + r.page }}</td><td class="nw">{{ r.marketing_ok ? 'Yes' : '—' }}</td>
          <td v-if="data.admin" class="n nw"><button class="link" type="button" @click="openEdit(r)">Edit</button><button class="link red" type="button" :disabled="busy === r.id" @click="del(r)">Delete</button></td></tr></tbody>
      </table></div>
      <EmptyState v-else icon="users" :title="qd ? 'No guests match' : 'No Wi-Fi sign-ins yet'" :text="qd ? 'Try another name, email or phone.' : 'Guests appear here when they sign in on aidihaven.com/freewifi for the Wi-Fi details.'" />
      <div v-if="pages > 1" class="pg"><button class="btn secondary sm" type="button" :disabled="page <= 1" @click="page--">Previous</button><span class="muted">Page {{ page }} of {{ pages }}</span><button class="btn secondary sm" type="button" :disabled="page >= pages" @click="page++">Next</button></div>
    </div>
    <AppModal :open="add.open" :title="add.id ? 'Edit Wi-Fi guest' : 'Add a Wi-Fi guest'" @close="add.open = false"><form class="mfrm" @submit.prevent="saveAdd">
      <label class="fld"><span>Full name</span><input v-model="add.name" required maxlength="120" autocomplete="off"></label>
      <label class="fld"><span>Email</span><input v-model="add.email" type="email" required maxlength="200" autocomplete="off"></label>
      <div class="two">
        <label class="fld"><span>Phone <em>optional</em></span><input v-model="add.phone" type="tel" maxlength="40" autocomplete="off"></label>
        <label class="fld"><span>When they stayed or signed in</span><input v-model="add.at" type="datetime-local" :required="!!add.id"><em v-if="!add.id">Leave empty for now.</em></label>
      </div>
      <p v-if="add.msg" class="error" role="alert">{{ add.msg }}</p>
      <div class="mact"><button class="btn secondary" type="button" @click="add.open = false">Cancel</button><button class="btn" :disabled="add.busy">{{ add.busy ? 'Saving…' : add.id ? 'Save changes' : 'Add guest' }}</button></div>
    </form></AppModal>
    <AppModal :open="imp.open" title="Import past Wi-Fi guests" wide @close="imp.open = false"><div class="imp">
      <p class="muted">A CSV or Excel sheet with a <b>Name</b> (or First and Last name) and <b>Email</b> column, and optionally <b>Phone</b> and <b>Date</b>. Guests already listed with the same email on the same day are skipped. <a :href="template" download="wifi-guests-template.csv">Download a template</a></p>
      <DropZone :compact="imp.read" accept=".csv,.xlsx,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" :disabled="imp.busy" :label="imp.busy && !imp.read ? 'Reading ' + (imp.file?.name ?? 'the file') + '…' : imp.file ? imp.file.name : 'Drag and drop your sheet here'" :hint="imp.file ? 'Drop or click to use another file' : 'or click to choose · CSV or Excel, up to 5 MB'" @change="readSheet" />
      <template v-if="imp.read && imp.rows.length">
        <p class="cnt"><b>{{ imp.rows.length }}</b> guest{{ imp.rows.length === 1 ? '' : 's' }} ready to add<template v-if="imp.skipped.length"> · {{ imp.skipped.length }} row{{ imp.skipped.length === 1 ? '' : 's' }} skipped</template></p>
        <div class="scroll pv"><table class="t" data-nosearch><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Date</th></tr></thead>
          <tbody><tr v-for="(r, i) in imp.rows.slice(0, 8)" :key="i"><td class="nm">{{ r.name }}</td><td>{{ r.email }}</td><td class="nw">{{ r.phone || '—' }}</td><td class="nw">{{ dayOf(r.at) }}</td></tr></tbody></table></div>
        <p v-if="imp.rows.length > 8" class="muted small">And {{ imp.rows.length - 8 }} more.</p>
        <details v-if="imp.skipped.length" class="sk"><summary>Rows skipped</summary><p v-for="x in imp.skipped.slice(0, 30)" :key="x.line" class="muted small">Row {{ x.line }}: {{ x.why }}</p></details>
      </template>
      <p v-if="imp.msg" class="error" role="alert">{{ imp.msg }}</p>
      <div class="mact"><button class="btn secondary" type="button" @click="imp.open = false">Cancel</button><button class="btn" type="button" :disabled="imp.busy || !imp.rows.length" @click="saveImp">{{ imp.busy && imp.read ? 'Adding…' : 'Add ' + (imp.rows.length || '') + ' guest' + (imp.rows.length === 1 ? '' : 's') }}</button></div>
    </div></AppModal>
  </div>
</template>
<style scoped>
.wf { display: grid; gap: 14px; }
.hd { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; } .hd h2 { margin: 0 0 4px; font-size: 18px; } .hd p { margin: 0; font-size: 13.5px; }
.ha { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.keep { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--c-muted); } .keep select { font: inherit; font-size: 13px; padding: 5px 8px; border: 1px solid var(--c-rule-strong); background: #fff; }
.sr input { width: 100%; max-width: 360px; font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); margin-bottom: 12px; }
.scroll { overflow-x: auto; }
.t { width: 100%; border-collapse: collapse; } .t th { text-align: left; font-weight: 400; font-size: 12px; color: var(--c-muted); padding: 8px 10px; border-bottom: 1px solid var(--c-rule); white-space: nowrap; }
.t td { padding: 11px 10px; border-bottom: 1px solid var(--c-rule); font-size: 13.5px; vertical-align: middle; } .t tbody tr:last-child td { border-bottom: 0; } .t tbody tr:hover { background: var(--c-paper-3); }
.t td a { color: var(--c-blue-deep); text-decoration: none; } .t td a:hover { text-decoration: underline; }
.nm { color: var(--c-ink); font-weight: 500; } .pgc { color: var(--c-muted); font-size: 12.5px; }
.vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.nw { white-space: nowrap; } .n { text-align: right; } .link { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; color: var(--c-blue-deep); cursor: pointer; } .link.red { color: var(--c-danger); }
.pg { display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: 14px; font-size: 13px; }
.mfrm, .imp { display: grid; gap: 14px; }
.fld { display: flex; flex-direction: column; gap: 6px; min-width: 0; } .fld > span { font-size: 13px; font-weight: 500; color: var(--c-ink-soft); } .fld > span em, .fld > em { font-style: normal; font-weight: 400; font-size: 12.5px; color: var(--c-muted); }
.fld input { width: 100%; font: inherit; font-size: 14px; padding: 9px 11px; border: 1px solid var(--c-rule-strong); background: #fff; color: var(--c-ink); border-radius: 0; } .fld input:focus { outline: none; border-color: var(--c-blue-deep); box-shadow: 0 0 0 3px var(--c-signal-soft); }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; } @media (max-width: 560px) { .two { grid-template-columns: 1fr; } }
.n .link + .link { margin-left: 14px; } .small { font-size: 12.5px; } .mfrm .small { display: block; margin-top: 4px; }
.mact { display: flex; justify-content: flex-end; gap: 10px; margin-top: 4px; }
.imp > p { margin: 0; font-size: 13.5px; } .imp a { color: var(--c-blue-deep); }
.pick { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; font-size: 13px; }
.cnt { margin: 0; font-size: 14px; } .pv { max-height: 300px; overflow: auto; border: 1px solid var(--c-rule); }
.sk summary { cursor: pointer; font-size: 13px; color: var(--c-blue-deep); } .sk p { margin: 4px 0 0; }
.okm { margin: 0; color: var(--c-blue-deep); font-size: 13.5px; }
.dd { position: relative; } .dd summary { list-style: none; cursor: pointer; } .dd summary::-webkit-details-marker { display: none; } .ddm { position: absolute; right: 0; top: calc(100% + 4px); background: #fff; border: 1px solid var(--c-rule-strong); box-shadow: 0 12px 28px -12px rgba(12,26,46,.3); z-index: 5; min-width: 160px; display: flex; flex-direction: column; padding: 6px; } .ddm a { padding: 8px 10px; color: var(--c-ink); text-decoration: none; font-size: 13.5px; } .ddm a:hover { background: var(--c-paper-2); }
</style>
