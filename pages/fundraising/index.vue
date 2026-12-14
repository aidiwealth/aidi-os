<script setup lang="ts">
import type { DrFolder, DrCtx } from '~/components/DrNode.vue'
// Fundraising: your data room and tracked links, the round and its investors, AI deal memos and SAFEs.
// Aidi OS: this page is only the data rooms (and their NDAs), under Funds & LPs.
const { data: meF } = useFetch<{ org: { kind: string } | null }>('/api/auth/me', { key: 'me', server: false })
const aidi = computed(() => !!meF.value && meF.value.org?.kind !== 'company')
useHead({ title: computed(() => (aidi.value ? 'Data rooms' : 'Fundraising')) })
interface F { id: string; title: string; folder: string; folder_id: string | null; sort: number; is_deck: boolean; room_id: string | null; written?: boolean; size_bytes: number; mime_type: string }
interface L { id: string; room_id: string | null; slug: string | null; name: string; file_ids: string[]; require_email: boolean; allow_download: boolean; expires: string | null; revoked: boolean; views: number; last_viewed_at: string | null; seconds: number; viewers: number }
interface R { id: string; name: string; instrument: string; currency: string; target: number | null; valuation_cap: number | null; discount: number | null; pre_money: number | null; status: string; target_close: string | null }
interface I { id: string; name: string; firm: string | null; email: string | null; stage: string; amount: number | null; notes: string | null }
interface PL { id: string; name: string; currency: string; target: number | null; instrument: string; valuation_cap: number | null; discount: number | null; status: string; target_close: string | null; committed: number; closed: number; in_play: number }
interface ND { id: string; scope: string; name: string; email: string; company: string | null; signature: string; nda_text: string; signed_at: string }
interface Room { id: string; name: string; description: string | null; files: number; links: number; views: number; financing?: boolean; financing_folder?: string | null }
interface D { rooms: Room[]; folders: DrFolder[]; handle: string | null; ndas: ND[]; company: string; currency: string; state: string; files: F[]; links: L[]; activity: { viewer_email: string | null; seconds: number; started_at: string; link: string; file: string | null }[]; pipelines: PL[]; memos: { id: string; title: string; updated_at: string }[]; safes: { id: string; investor_name: string; amount: number; currency: string; valuation_cap: number | null; discount: number | null; safe_date: string }[]; base: string }
const { data, refresh } = await useFetch<D>('/api/fundraising')
const route = useRoute(); const router = useRouter()
const ALL_TABS = [['overview', 'Overview'], ['round', 'Pipelines'], ['find', 'Find investors & grants'], ['room', 'Data room'], ['memo', 'Deal memo'], ['safe', 'SAFEs'], ['nda', 'NDAs']] as const
const TABS = computed(() => (aidi.value ? ALL_TABS.filter(([k]) => k === 'room' || k === 'nda') : ALL_TABS))
const ndaView = ref<ND | null>(null)
const host = computed(() => (data.value?.base ?? 'https://app.finvry.com/d/').replace(/^https?:\/\//, '').replace(/\/d\/$/, ''))
const shortUrl = (l: { slug: string | null }) => (l.slug && data.value?.handle ? host.value + '/' + data.value.handle + '/' + l.slug : '')
const main = computed(() => data.value?.pipelines.find((p) => p.status === 'open') ?? data.value?.pipelines[0] ?? null)
const tab = computed(() => (TABS.value.find(([k]) => k === route.query.t)?.[0] ?? (aidi.value ? 'room' : 'overview')))
// Data rooms: several per company, each with its own files, written documents and tracked links.
const room = ref(String(route.query.room ?? ''))
const curRoom = computed(() => data.value?.rooms.find((r) => r.id === room.value) ?? data.value?.rooms[0] ?? null)
const inRoom = (rid: string | null) => (rid ?? data.value?.rooms[0]?.id) === curRoom.value?.id
const roomFiles = computed(() => (data.value?.files ?? []).filter((f) => inRoom(f.room_id)))
const roomLinks = computed(() => (data.value?.links ?? []).filter((l) => inRoom(l.room_id)))
watch(room, (r) => router.replace({ query: { ...route.query, room: r || undefined } }))
const rm = reactive({ open: false, id: '', name: '', description: '', financing: false, financing_folder: '', msg: '' })
function editRoom(r?: Room) { Object.assign(rm, { open: true, id: r?.id ?? '', name: r?.name ?? '', description: r?.description ?? '', financing: !!r?.financing, financing_folder: r?.financing_folder ?? '', msg: '' }) }
async function saveRoom() { try { const r = await $fetch<{ id: string }>('/api/fundraising/rooms', { method: 'POST', body: { id: rm.id || undefined, name: rm.name, description: rm.description, financing: rm.financing, financing_folder: rm.financing_folder } }); rm.open = false; await refresh(); room.value = r.id } catch (e) { rm.msg = err(e) } }
// Written documents: kept as text for editing, shared as PDFs.
const wd = reactive({ open: false, id: '', title: '', folder: 'General', body: '', busy: false, msg: '' })
async function openWrite(f?: F) {
  Object.assign(wd, { open: true, id: f?.id ?? '', title: f ? f.title.replace(/\.pdf$/i, '') : '', folder: f?.folder ?? 'General', body: '', busy: !!f, msg: '' })
  if (f) { try { const x = await $fetch<{ title: string; folder: string; body: string }>('/api/fundraising/files/' + f.id); wd.body = x.body ?? ''; wd.folder = x.folder } catch (e) { wd.msg = err(e) } finally { wd.busy = false } }
}
async function saveWrite() { wd.busy = true; wd.msg = ''; try { await $fetch('/api/fundraising/files/write', { method: 'POST', body: { id: wd.id || undefined, room_id: curRoom.value?.id, title: wd.title, folder: wd.folder, body: wd.body } }); wd.open = false; await refresh() } catch (e) { wd.msg = err(e) } finally { wd.busy = false } }
const FOLDERS = ['General', 'Financials', 'Legal', 'Product', 'Team', 'Customers', 'Cap table', 'Company']
// Overview: every pipeline, with totals per currency.
const openPipes = computed(() => (data.value?.pipelines ?? []).filter((p) => p.status === 'open'))
const shownPipes = computed(() => data.value?.pipelines ?? []) // open ones first (the API orders them)
const totals = computed(() => { const m: Record<string, { committed: number; closed: number; target: number }> = {}; for (const p of shownPipes.value) { const t = (m[p.currency] ??= { committed: 0, closed: 0, target: 0 }); t.committed += p.committed; t.closed += p.closed; t.target += p.target ?? 0 } return Object.entries(m) })
const inPlay = computed(() => shownPipes.value.reduce((a, p) => a + p.in_play, 0))
const go = (t: string) => (t === 'find' ? navigateTo('/fundraising/prospects') : router.replace({ query: { t } }))
const SYM: Record<string, string> = { USD: '$', NGN: '₦' }
const cur = computed(() => main.value?.currency ?? data.value?.currency ?? 'USD')
const money = (v: number | null | undefined, c = cur.value) => (v == null ? '—' : (SYM[c] ?? '') + Math.round(v).toLocaleString('en-US'))
const STAGES = [['contacted', 'Contacted'], ['meeting', 'Meeting'], ['diligence', 'Diligence'], ['committed', 'Committed'], ['signed', 'Signed'], ['wired', 'Wired'], ['passed', 'Passed']] as const
const committed = computed(() => main.value?.committed ?? 0); const closed = computed(() => main.value?.closed ?? 0)
const pct = (v: number, tg = main.value?.target) => (tg ? Math.min(100, Math.round((v / tg) * 100)) : 0)
const mins = (s: number) => (s < 60 ? s + 's' : Math.round(s / 60) + ' min')
// Recent data room activity, one row per person (and link): when they last looked, how long, and the files they opened.
const ago = (d: string) => { const m = Math.round((Date.now() - new Date(d).getTime()) / 60000); return m < 1 ? 'Just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : when(d) }
const initials = (e: string | null) => (e ? e.split('@')[0]!.split(/[._-]+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join('') || e[0]!.toUpperCase() : '?')
const actGroups = computed(() => {
  const gs: { key: string; email: string | null; link: string; last: string; seconds: number; files: { name: string; seconds: number }[] }[] = []
  for (const a of [...(data.value?.activity ?? [])].sort((x, y) => y.started_at.localeCompare(x.started_at))) {
    const key = (a.viewer_email ?? '') + '|' + a.link
    let g = gs.find((x) => x.key === key)
    if (!g) { if (gs.length >= 5) continue; g = { key, email: a.viewer_email, link: a.link, last: a.started_at, seconds: 0, files: [] }; gs.push(g) }
    g.seconds += a.seconds || 0
    const nm = a.file ?? 'The data room', f = g.files.find((x) => x.name === nm)
    if (f) f.seconds += a.seconds || 0; else g.files.push({ name: nm, seconds: a.seconds || 0 })
  }
  return gs
})
const when = (d: string) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Something went wrong.'
const msg = ref(''); const ok = ref(''); const busy = ref(false)

// data room: upload
const up = reactive({ open: false, folder: 'General', folder_id: '' as string, is_deck: false })
// The upload box puts files in any folder of this room (sub-folders included), or a new category.
watch(() => up.open, (o) => { if (o) { const first = destinations.value.find((d) => d.room === curRoom.value?.name); Object.assign(up, { folder_id: first?.id ?? 'new', folder: '' }) } })
const genDoc = reactive({ open: false, kind: 'safe' as 'safe' | 'memo' | 'nda' | 'update' | 'forecast' | 'captable' | 'proforma', id: '', format: 'pdf' as 'pdf' | 'xlsx', busy: false, msg: '' })
const { data: gens, refresh: refreshGens } = await useFetch<{ safes: { id: string; title: string }[]; memos: { id: string; title: string }[]; updates: { id: string; title: string }[]; forecasts: { id: string; title: string }[]; captables: { id: string; title: string }[]; nda: boolean }>('/api/fundraising/generated', { key: 'room-gens', default: () => ({ safes: [], memos: [], updates: [], forecasts: [], captables: [], nda: false }) })
// SAFEs already held (on the cap table, with their signed documents), beside the ones drafted here.
interface HS { id: string; kind: string; amount: number; currency: string; valuation_cap: number | null; discount_pct: number | null; post_money: boolean; mfn: boolean; interest_pct: number | null; issued_on: string; maturity_on: string | null; status: string; holder_id: string; investor: string; docs: { document_id: string; title: string; kind: string; round: string | null; in_room: boolean }[]; rights: string[] }
const { data: held } = await useLazyFetch<{ captable: string | null; items: HS[] }>('/api/fundraising/safes/held', { server: false, default: () => ({ captable: null, items: [] }) })
const heldOpen = computed(() => (held.value?.items ?? []).filter((x) => x.status === 'outstanding'))
const heldTotal = computed(() => heldOpen.value.reduce((a, x) => a + x.amount, 0))
const RL: Record<string, string> = { pro_rata: 'Pro rata', super_pro_rata: 'Super pro rata', information: 'Information', board_seat: 'Board seat', board_observer: 'Observer', mfn: 'MFN', veto: 'Veto', rofr: 'ROFR', co_sale: 'Co-sale', drag_along: 'Drag-along', tag_along: 'Tag-along', redemption: 'Redemption', anti_dilution: 'Anti-dilution', liquidation_pref: 'Liquidation pref', participation: 'Participation', vesting: 'Vesting', acceleration: 'Acceleration', other: 'Other' }
async function openHeldDoc(id: string) { const r = await $fetch<{ url: string }>('/api/documents/' + id + '/download'); window.open(r.url, '_blank') }
const genList = computed(() => (genDoc.kind === 'safe' ? gens.value?.safes : genDoc.kind === 'memo' ? gens.value?.memos : genDoc.kind === 'update' ? gens.value?.updates : genDoc.kind === 'forecast' ? gens.value?.forecasts : genDoc.kind === 'captable' || genDoc.kind === 'proforma' ? gens.value?.captables : []) ?? [])
async function addGen() { genDoc.busy = true; genDoc.msg = ''; try { await $fetch('/api/fundraising/files/generated', { method: 'POST', body: { room_id: curRoom.value?.id, kind: genDoc.kind, id: genDoc.kind === 'nda' ? undefined : genDoc.id, format: genDoc.kind === 'forecast' ? genDoc.format : 'pdf' } }); genDoc.open = false; await refresh() } catch (e) { genDoc.msg = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not add it.' } finally { genDoc.busy = false } }
const fromDeck = reactive({ open: false, deck_id: '', is_deck: true, busy: false, msg: '' })
const { data: myDecks } = await useFetch<{ decks: { id: string; title: string; primary_deck: boolean; versions: number; stats: { total: number } }[] }>('/api/documents/decks', { key: 'room-decks', default: () => ({ decks: [] }) })
async function addDeck() { fromDeck.busy = true; fromDeck.msg = ''; try { await $fetch('/api/fundraising/files/deck', { method: 'POST', body: { deck_id: fromDeck.deck_id, is_deck: fromDeck.is_deck, room_id: curRoom.value?.id } }); fromDeck.open = false; await refresh() } catch (e) { fromDeck.msg = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not add the deck.' } finally { fromDeck.busy = false } }
async function upload(ev: Event) { const files = Array.from((ev.target as HTMLInputElement).files ?? []); busy.value = true; msg.value = ''
  for (const f of files) { const fd = new FormData(); fd.append('file', f); fd.append('folder', up.folder); if (up.folder_id && up.folder_id !== 'new' && !up.is_deck) fd.append('folder_id', up.folder_id); fd.append('is_deck', String(up.is_deck && files.length === 1)); if (curRoom.value) fd.append('room_id', curRoom.value.id); try { await $fetch('/api/fundraising/files', { method: 'POST', body: fd }) } catch (e) { msg.value = f.name + ': ' + err(e) } }
  busy.value = false; up.open = false; await refresh() }
// The room's folders: categories in the company's order, sub-folders at any depth, links to folders elsewhere.
const roomFolders = computed(() => (data.value?.folders ?? []).filter((f) => f.room_id === curRoom.value?.id))
const byPos = (a: { position: number; name: string }, b: { position: number; name: string }) => a.position - b.position || a.name.localeCompare(b.name)
const kidsOf = (id: string | null, room = curRoom.value?.id) => (data.value?.folders ?? []).filter((f) => f.room_id === room && f.parent_id === id).sort(byPos)
const roots = computed(() => kidsOf(null))
const filesIn = (id: string) => roomFiles.value.filter((f) => !f.is_deck && f.folder_id === id).sort((a, b) => a.sort - b.sort || a.title.localeCompare(b.title))
const countIn = (id: string): number => filesIn(id).length + kidsOf(id).reduce((t, k) => t + countIn(k.id), 0)
const deckFiles = computed(() => roomFiles.value.filter((f) => f.is_deck))
const loose = computed(() => roomFiles.value.filter((f) => !f.is_deck && (!f.folder_id || !roomFolders.value.some((x) => x.id === f.folder_id))))
const opened = ref<Record<string, boolean>>({})
const isOpen = (id: string) => opened.value[id] ?? !(data.value?.folders.find((f) => f.id === id)?.parent_id)
const pathOf = (f: DrFolder): string => { const p = f.parent_id ? data.value?.folders.find((x) => x.id === f.parent_id) : null; return (p ? pathOf(p) + ' › ' : '') + f.name }
// Every folder a file can go into, room by room, in menu order.
const destinations = computed(() => { const out: { id: string; label: string; room: string }[] = []
  for (const r of data.value?.rooms ?? []) { const walk = (pid: string | null, pre: string) => { for (const f of kidsOf(pid, r.id)) { if (f.link_url) continue; const l = pre + f.name; out.push({ id: f.id, label: l, room: r.name }); walk(f.id, l + ' › ') } }; walk(null, '') }
  return out })
const post = (url: string, body: Record<string, unknown>) => $fetch<{ ok: boolean; id?: string | null }>(url, { method: 'POST', body })
async function act(fn: () => Promise<unknown>) { msg.value = ''; try { await fn(); await refresh() } catch (e) { msg.value = err(e) } }
const over = ref('')
const upBusy = ref('')
let dragging: { k: 'file' | 'folder'; id: string } | null = null
const dr: DrCtx = {
  kids: (id) => kidsOf(id), files: (id) => filesIn(id) as never, count: countIn, isOpen, toggle: (id) => { opened.value = { ...opened.value, [id]: !isOpen(id) } }, over,
  drag: (e, k, id) => { dragging = { k, id }; e.dataTransfer?.setData('text/plain', k + ':' + id); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move' },
  drop: (e, t) => { over.value = ''; const d = dragging; dragging = null
    if (!d && t.folder && !t.folder.link_url && e.dataTransfer?.files.length) return uploadTo(t.folder.id, Array.from(e.dataTransfer.files))
    if (!d) return
    if (t.folder) {
      if (t.folder.link_url || d.id === t.folder.id) return
      if (d.k === 'file') return act(() => post('/api/fundraising/files/move', { ids: [d.id], folder_id: t.folder!.id }))
      return act(() => post('/api/fundraising/folders', { action: 'move', id: d.id, parent_id: t.folder!.id, room_id: t.folder!.room_id }))
    }
    if (t.file && d.k === 'file' && d.id !== t.file.id) { const target = t.file as F
      return act(async () => { const src = roomFiles.value.find((x) => x.id === d.id); if (src?.folder_id !== target.folder_id) await post('/api/fundraising/files/move', { ids: [d.id], folder_id: target.folder_id })
        const list = filesIn(target.folder_id!).map((x) => x.id).filter((x) => x !== d.id); list.splice(list.indexOf(target.id), 0, d.id); await post('/api/fundraising/files/move', { ids: list, order: true }) }) }
  },
  busy: upBusy,
  folder: (f, what) => {
    if (what === 'upload') { up.open = true; nextTick(() => { up.folder_id = f.id; up.is_deck = false }) }
    else if (what === 'sub') newFolder(f.id)
    else if (what === 'link') newFolder(f.id, true)
    else if (what === 'up' || what === 'down') { const sib = kidsOf(f.parent_id); const i = sib.findIndex((x) => x.id === f.id), j = i + (what === 'up' ? -1 : 1); if (j < 0 || j >= sib.length) return; const ids = sib.map((x) => x.id); [ids[i], ids[j]] = [ids[j]!, ids[i]!]; act(() => post('/api/fundraising/folders', { action: 'order', ids })) }
    else if (what === 'delete') delFolder(f)
    else editFolder(f, what)
  },
  file: (f, what) => { const x = roomFiles.value.find((y) => y.id === f.id)!; if (what === 'rename') renameFile(x); else if (what === 'move') moveFile(x); else if (what === 'edit') openWrite(x); else delRecord('dr_file', x.id, x.title) } }
// Delete with a confirmation (the same check the delete buttons elsewhere use).
async function delRecord(type: string, id: string, name: string, after?: () => void) { if (!await askConfirm('Delete ' + name + '? This cannot be undone.')) return; await act(async () => { await $fetch('/api/records/' + type + '/' + id, { method: 'DELETE' }); after?.() }) }
async function delFolder(f: DrFolder) { if (countIn(f.id)) { msg.value = 'Move or delete the files in ' + f.name + ' first.'; return } if (!await askConfirm('Delete ' + f.name + '?')) return; await act(() => post('/api/fundraising/folders', { action: 'delete', id: f.id })) }
provide('dr', dr)
// Upload straight into a folder: its Upload button, or files dropped from the computer onto its name.
async function uploadTo(folderId: string, files: File[]) {
  if (!files.length) return
  upBusy.value = folderId; msg.value = ''
  for (const f of files) { const fd = new FormData(); fd.append('file', f); fd.append('folder_id', folderId); try { await $fetch('/api/fundraising/files', { method: 'POST', body: fd }) } catch (e) { msg.value = f.name + ': ' + err(e) } }
  upBusy.value = ''; opened.value = { ...opened.value, [folderId]: true }; await refresh()
}
// Rename a file (the name investors see).
const rn = reactive({ open: false, id: '', title: '', busy: false, msg: '' })
function renameFile(f: F) { Object.assign(rn, { open: true, id: f.id, title: f.title, busy: false, msg: '' }) }
async function saveRename() { rn.busy = true; rn.msg = ''; try { await post('/api/fundraising/files/rename', { id: rn.id, title: rn.title.trim() }); rn.open = false; await refresh() } catch (e) { rn.msg = err(e) } finally { rn.busy = false } }
// Dropping a folder on the strip under the list makes it a top-level category of this room.
function dropTop() { over.value = ''; const d = dragging; dragging = null; if (d?.k === 'folder') act(() => post('/api/fundraising/folders', { action: 'move', id: d.id, parent_id: null, room_id: curRoom.value!.id })) }
// New category, sub-folder or link.
const nf = reactive({ open: false, link: false, parent: '', name: '', url: '', busy: false, msg: '' })
function newFolder(parent = '', link = false) { Object.assign(nf, { open: true, link, parent, name: '', url: '', busy: false, msg: '' }) }
async function saveNew() { nf.busy = true; nf.msg = ''; try { await post('/api/fundraising/folders', { action: 'create', room_id: curRoom.value!.id, parent_id: nf.parent || null, name: nf.name, link_url: nf.link ? nf.url : undefined }); if (nf.parent) opened.value = { ...opened.value, [nf.parent]: true }; nf.open = false; await refresh() } catch (e) { nf.msg = err(e) } finally { nf.busy = false } }
// Edit a folder: rename (and change a link), move it (inside another folder, to the top level, or to another room),
// make it a data room of its own, or delete it once empty.
const fe = reactive({ open: false, f: null as DrFolder | null, act: 'rename' as 'rename' | 'move' | 'own' | 'delete', name: '', url: '', dest: '', busy: false, msg: '' })
function editFolder(f: DrFolder, what: 'rename' | 'move' | 'own' = 'rename') { Object.assign(fe, { open: true, f, act: what, name: f.name, url: f.link_url ?? '', dest: '', busy: false, msg: '' }); fe.dest = feDest.value.find((x) => x.id !== (f.parent_id ?? 'top:' + f.room_id))?.id ?? '' }
const feDest = computed(() => { if (!fe.f) return []; const bad = new Set<string>(); const mark = (id: string) => { bad.add(id); for (const k of (data.value?.folders ?? []).filter((x) => x.parent_id === id)) mark(k.id) }; mark(fe.f.id)
  return [...(data.value?.rooms ?? []).map((r) => ({ id: 'top:' + r.id, label: 'Top level', room: r.name })), ...destinations.value.filter((x) => !bad.has(x.id))].sort((a, b) => (a.room === curRoom.value?.name ? -1 : 0) - (b.room === curRoom.value?.name ? -1 : 0)) })
async function saveFolder() {
  const f = fe.f!; fe.busy = true; fe.msg = ''
  try {
    if (fe.act === 'rename') await post('/api/fundraising/folders', { action: 'update', id: f.id, name: fe.name.trim(), link_url: f.link_url ? fe.url.trim() : undefined })
    else if (fe.act === 'move') { if (!fe.dest) throw new Error('Choose where it goes.'); const top = fe.dest.startsWith('top:'); await post('/api/fundraising/folders', { action: 'move', id: f.id, parent_id: top ? null : fe.dest, room_id: top ? fe.dest.slice(4) : data.value!.folders.find((x) => x.id === fe.dest)!.room_id }) }
    else if (fe.act === 'own') { const r = await post('/api/fundraising/folders', { action: 'own', id: f.id }); fe.open = false; await refresh(); if (r.id) room.value = r.id; return }
    else await post('/api/fundraising/folders', { action: 'delete', id: f.id })
    fe.open = false; await refresh()
  } catch (e) { fe.msg = e instanceof Error && !('data' in e) ? e.message : err(e) } finally { fe.busy = false }
}
// Move one file into any folder of any room.
const mv = reactive({ open: false, id: '', title: '', dest: '', busy: false, msg: '' })
function moveFile(f: F) { Object.assign(mv, { open: true, id: f.id, title: f.title, dest: f.folder_id ?? '', busy: false, msg: '' }) }
async function saveMove() { mv.busy = true; mv.msg = ''; try { await post('/api/fundraising/files/move', { ids: [mv.id], folder_id: mv.dest }); mv.open = false; await refresh() } catch (e) { mv.msg = err(e) } finally { mv.busy = false } }
const catsIn = (roomId: string) => [...new Set([...kidsOf(null, roomId).filter((f) => !f.link_url).map((f) => f.name), ...FOLDERS])]
const mg = reactive({ open: false, into: '', as_category: true, busy: false, msg: '' })
function openMerge() { Object.assign(mg, { open: true, into: data.value!.rooms.find((r) => r.id !== curRoom.value?.id)?.id ?? '', as_category: true, busy: false, msg: '' }) }
async function saveMerge() { mg.busy = true; mg.msg = ''; try { const r = await $fetch<{ id: string }>('/api/fundraising/rooms/merge', { method: 'POST', body: { from: curRoom.value!.id, into: mg.into, as_category: mg.as_category } }); mg.open = false; await refresh(); room.value = r.id } catch (e) { mg.msg = err(e) } finally { mg.busy = false } }
// links
const lk = reactive({ open: false, id: '', name: '', slug: '', short: '', all: true, file_ids: [] as string[], require_email: true, allow_download: false, days: 30, url: '' })
function newLink() { Object.assign(lk, { open: true, id: '', name: '', slug: '', short: '', all: true, file_ids: [], require_email: true, allow_download: false, days: 30, url: '' }) }
async function saveLink() { busy.value = true; msg.value = ''; try { const r = await $fetch<{ url?: string; short?: string | null }>('/api/fundraising/links', { method: 'POST', body: { id: lk.id || undefined, room_id: curRoom.value?.id, name: lk.name, slug: lk.slug, file_ids: lk.all ? [] : lk.file_ids, require_email: lk.require_email, allow_download: lk.allow_download, days: lk.days } }); lk.url = r.short || r.url || ''; lk.short = r.short ?? ''; if (!r.url) lk.open = false; await refresh() } catch (e) { msg.value = err(e) } finally { busy.value = false } }
async function revoke(l: L, revoked: boolean) { try { await $fetch('/api/fundraising/links', { method: 'POST', body: { id: l.id, name: l.name, file_ids: l.file_ids, require_email: l.require_email, allow_download: l.allow_download, days: 0, revoked } }); await refresh() } catch (e) { msg.value = err(e) } }
const copied = ref(''); async function copy(u: string) { await navigator.clipboard.writeText(u); copied.value = u; setTimeout(() => (copied.value = ''), 1500) }
// round
const rd = reactive({ open: false, id: '', name: 'Pre-seed', instrument: 'safe', currency: 'USD', target: '' as string | number, valuation_cap: '' as string | number, discount: '' as string | number, pre_money: '' as string | number, status: 'open', target_close: '' })
function editRound() { const r = null as R | null; Object.assign(rd, r ? { open: true, id: r.id, name: r.name, instrument: r.instrument, currency: r.currency, target: r.target ?? '', valuation_cap: r.valuation_cap ?? '', discount: r.discount ?? '', pre_money: r.pre_money ?? '', status: r.status, target_close: r.target_close ?? '' } : { open: true, id: '', currency: data.value?.currency ?? 'USD' }) }
async function saveRound() { busy.value = true; msg.value = ''; try { const r = await $fetch<{ id: string }>('/api/crm/pipelines', { method: 'POST', body: { ...rd, id: rd.id || undefined } }); rd.open = false; await navigateTo('/fundraising/pipelines/' + r.id) } catch (e) { msg.value = err(e) } finally { busy.value = false } }
const inv = reactive({ open: false, id: '', name: '', firm: '', email: '', stage: 'contacted', amount: '' as string | number, notes: '' })
function editInv(i?: I) { Object.assign(inv, i ? { open: true, id: i.id, name: i.name, firm: i.firm ?? '', email: i.email ?? '', stage: i.stage, amount: i.amount ?? '', notes: i.notes ?? '' } : { open: true, id: '', name: '', firm: '', email: '', stage: 'contacted', amount: '', notes: '' }) }
async function saveInv() { busy.value = true; msg.value = ''; try { inv.open = false } catch (e) { msg.value = err(e) } finally { busy.value = false } }
async function moveStage(i: I, stage: string) { void i; void stage }
// memo
async function newMemo() { try { const r = await $fetch<{ id: string }>('/api/fundraising/memo', { method: 'POST', body: { title: (data.value?.company ?? 'Company') + ': investment memo' } }); await navigateTo('/fundraising/memo/' + r.id) } catch (e) { msg.value = err(e) } }
// SAFE flow
const sf = reactive({ open: false, step: 1, investor_name: '', investor_email: '', amount: '' as string | number, currency: 'USD', valuation_cap: '' as string | number, discount: '' as string | number, mfn: false, pro_rata: false, company_name: '', company_state: 'Delaware', signatory_name: '', signatory_title: 'Chief Executive Officer', safe_date: new Date().toISOString().slice(0, 10) })
function newSafe(i?: I) { Object.assign(sf, { open: true, step: 1, investor_name: i?.name ?? '', investor_email: i?.email ?? '', amount: i?.amount ?? '', currency: cur.value, valuation_cap: main.value?.valuation_cap ?? '', discount: main.value?.discount ?? '', mfn: false, pro_rata: false, company_name: data.value?.company ?? '', company_state: data.value?.state && data.value.state !== 'Other US state' ? data.value.state : 'Delaware' }) }
function safeFromInv() { const i = undefined as I | undefined; inv.open = false; newSafe(i) }
async function saveSafe() { busy.value = true; msg.value = ''; try { const r = await $fetch<{ id: string }>('/api/fundraising/safes', { method: 'POST', body: { ...sf } }); sf.open = false; await navigateTo('/fundraising/safe/' + r.id) } catch (e) { msg.value = err(e) } finally { busy.value = false } }
</script>

<template>
  <section v-if="data">
    <p class="label">{{ aidi ? 'Funds & LPs' : 'Investors' }}</p>
    <div class="hd"><h1>{{ aidi ? 'Data rooms' : 'Fundraising' }}</h1><div class="row"><button class="btn" :class="{ secondary: !aidi }" @click="go('room'); newLink()">Share data room</button><button v-if="!aidi" class="btn" @click="newSafe()">Create a SAFE</button></div></div>
    <nav class="tabs"><button v-for="[k, l] in TABS" :key="k" :class="{ on: tab === k }" @click="go(k)">{{ l }}</button></nav>
    <p v-if="msg" class="error">{{ msg }}</p><p v-if="ok" class="ok">{{ ok }}</p>

    <template v-if="tab === 'overview'">
      <div v-if="shownPipes.length" class="card ov">
        <div class="ovh"><div><span class="mut">{{ shownPipes.length }} pipeline{{ shownPipes.length === 1 ? '' : 's' }}{{ openPipes.length && openPipes.length < shownPipes.length ? ' · ' + openPipes.length + ' open' : '' }}</span>
          <h2 v-for="[c, t] in totals" :key="c">{{ money(t.committed, c) }} <em>committed{{ t.target ? ' of ' + money(t.target, c) : '' }} · {{ money(t.closed, c) }} closed</em></h2></div>
          <button class="btn secondary" @click="go('round')">All pipelines</button></div>
        <NuxtLink v-for="p in shownPipes" :key="p.id" :to="'/fundraising/pipelines/' + p.id" class="ovr"><span class="ovn"><b>{{ p.name }}<span v-if="p.status !== 'open'" class="pill off">Closed</span></b><em>{{ ({ safe: 'SAFE', priced: 'Priced round', convertible_note: 'Convertible note', grant: 'Grants', debt: 'Debt', mixed: 'Mixed' } as Record<string, string>)[p.instrument] ?? 'SAFE' }}{{ p.valuation_cap ? ' · ' + money(p.valuation_cap, p.currency) + ' cap' : '' }}{{ p.target_close ? ' · close ' + new Date(p.target_close + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '' }}</em></span>
          <span class="ovb"><span class="bar"><i class="c" :style="{ width: pct(p.committed, p.target) + '%' }" /><i class="w" :style="{ width: pct(p.closed, p.target) + '%' }" /></span><em>{{ money(p.committed, p.currency) }} committed{{ p.target ? ' of ' + money(p.target, p.currency) + ' · ' + pct(p.committed, p.target) + '%' : ' · no target set' }}</em></span>
          <span class="ovs">{{ p.in_play }} in play<em>{{ money(p.closed, p.currency) }} closed</em></span></NuxtLink></div>
      <EmptyState v-else card icon="fundraising" title="Set up your raise" text="Create a pipeline to track your raise."><button class="btn" @click="editRound()">New pipeline</button></EmptyState>
      <div class="fx-stats"><StatTile label="Investors in play" :value="inPlay" icon="users" tone="n" /><StatTile label="Data room files" :value="data.files.length" :note="data.rooms.length > 1 ? data.rooms.length + ' data rooms' : ''" icon="doc" tone="b" />
        <StatTile label="Data room views" :value="data.links.reduce((t, l) => t + l.views, 0)" icon="chart" tone="c" /><StatTile label="Time spent" :value="mins(data.links.reduce((t, l) => t + l.seconds, 0))" icon="clock" tone="g" /></div>
      <div class="two"><div class="card act"><div class="acth"><h3>Recent data room activity</h3><span v-if="data.activity.length" class="mut">{{ actGroups.length }} {{ actGroups.length === 1 ? 'person' : 'people' }} lately</span></div>
          <div v-for="g in actGroups" :key="g.key" class="ag">
            <span class="av" aria-hidden="true">{{ initials(g.email) }}</span>
            <div class="agb">
              <div class="agt"><b :title="g.email ?? ''">{{ g.email ?? 'A visitor without an email' }}</b><span class="agw">{{ ago(g.last) }}</span></div>
              <span class="ags">{{ g.files.every((f) => f.name === 'The data room') ? 'Opened the data room' : 'Opened ' + g.files.length + (g.files.length === 1 ? ' file' : ' files') }} via {{ g.link }}{{ g.seconds ? ' · ' + mins(g.seconds) + ' in total' : '' }}</span>
              <div class="agf"><span v-for="f in g.files.slice(0, 4)" :key="f.name" class="fc" :title="f.name"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.5h5.5L12.5 4.5v10h-8.5z" fill="none" stroke="currentColor" stroke-width="1.3" /><path d="M9.5 1.5v3h3" fill="none" stroke="currentColor" stroke-width="1.3" /></svg><em>{{ f.name.replace(/\.pdf$/i, '') }}</em><i v-if="f.seconds">{{ mins(f.seconds) }}</i></span><span v-if="g.files.length > 4" class="fc more">+{{ g.files.length - 4 }} more</span></div>
            </div>
          </div>
          <div v-if="!data.activity.length" class="act0"><span class="av" aria-hidden="true">·</span><p class="mut">No views yet. Share your data room or investor page and every open shows here.</p></div></div>
        <div class="card"><h3>Next steps</h3><NuxtLink to="/fundraising/prospects" class="nx fnd"><b>Find investors and grants</b><span>Matched to your stage and sector</span></NuxtLink><button class="nx" @click="go('room'); up.open = true"><b>Upload your deck</b><span>Then share tracked links with investors</span></button><button class="nx" @click="newMemo()"><b>Write your deal memo with AI</b><span>From your numbers and a few notes</span></button><button class="nx" @click="newSafe()"><b>Create a SAFE</b><span>Post-money cap, discount, MFN</span></button></div></div>
    </template>

    <template v-else-if="tab === 'room'">
      <div class="rms"><button v-for="r in data.rooms" :key="r.id" :class="{ on: curRoom?.id === r.id }" @click="room = r.id">{{ r.name }}<em>{{ r.files }}</em></button><button class="nr" @click="editRoom()">+ New data room</button></div>
      <div v-if="curRoom" class="rmh"><div><h2>{{ curRoom.name }}</h2><span class="mut">{{ curRoom.description || roomFiles.length + ' file' + (roomFiles.length === 1 ? '' : 's') + ' · investors only see what each link shares' }}</span></div>
        <div class="rma"><MoreMenu label="+ Add"><p>Files</p><button @click="up.open = true">Upload files</button><button @click="openWrite()">Write a document</button><button @click="genDoc.open = true; genDoc.msg = ''; refreshGens()">A {{ $biz }} document</button><button @click="fromDeck.open = true; fromDeck.deck_id = myDecks?.decks.find((d) => d.primary_deck)?.id ?? myDecks?.decks[0]?.id ?? ''">From Decks</button><p>Folders</p><button @click="newFolder()">New category</button><button @click="newFolder('', true)">Link to a folder elsewhere</button></MoreMenu>
          <button class="btn" :disabled="!roomFiles.length" @click="newLink()">Share</button>
          <MoreMenu dots label="Room actions"><button @click="editRoom(curRoom)">Room settings</button><button v-if="data.rooms.length > 1" @click="openMerge()">Merge into another room</button><template v-if="data.rooms.length > 1"><hr><button class="red" @click="delRecord('dr_room', curRoom.id, curRoom.name + ' with its files and links', () => { room = '' })">Delete this room</button></template></MoreMenu></div></div>
      <div class="two"><div><div class="fhd"><h3>Files</h3></div>
        <div v-if="deckFiles.length" class="card fold"><div class="flh"><span class="fl">Pitch deck<em>{{ deckFiles.length }}</em></span></div><div v-for="f in deckFiles" :key="f.id" class="fi"><FileBadge :name="f.title" :mime="f.mime_type" /><span class="ft">{{ f.title }}<em>{{ (f.size_bytes / 1e6).toFixed(1) }} MB</em></span><MoreMenu dots :label="'Actions for ' + f.title"><button @click="renameFile(f)">Rename</button><hr><button class="red" @click="delRecord('dr_file', f.id, f.title)">Delete</button></MoreMenu></div></div>
        <DrNode v-for="f in roots" :key="f.id" :f="f" :depth="0" />
        <div v-if="loose.length" class="card fold"><div class="flh"><span class="fl">Not in a folder<em>{{ loose.length }}</em></span></div><div v-for="f in loose" :key="f.id" class="fi"><FileBadge :name="f.title" :mime="f.mime_type" /><span class="ft">{{ f.title }}</span><MoreMenu dots :label="'Actions for ' + f.title"><button @click="renameFile(f)">Rename</button><button @click="moveFile(f)">Move to…</button><hr><button class="red" @click="delRecord('dr_file', f.id, f.title)">Delete</button></MoreMenu></div></div>
        <div v-if="roots.length" class="dtop" :class="{ over: over === 'top' }" @dragover.prevent="over = 'top'" @dragleave="over === 'top' && (over = '')" @drop.prevent="dropTop">Drag ⋮⋮ to reorder or move into a folder · drop files from your computer onto a folder to upload them there · drop a folder here to make it a category. Investors see this order.</div>
        <p v-if="curRoom?.financing" class="fine">Cap table documents are filed in this room{{ curRoom.financing_folder ? ', under ' + curRoom.financing_folder + ' with a sub-folder per round' : ', one category per round' }}.</p>
          <EmptyState v-if="!roomFiles.length" card icon="upload" title="This data room is empty" text="Upload your deck and documents, or write one here."><div class="row"><button class="btn" @click="up.open = true">Upload files</button><button class="btn secondary" @click="openWrite()">Write a document</button></div></EmptyState></div>
        <div><h3>Tracked links</h3><div v-for="l in roomLinks" :key="l.id" class="card lnk" :class="{ dead: l.revoked }"><div class="lh"><b>{{ l.name }}</b><span class="pill" :class="{ off: l.revoked }">{{ l.revoked ? 'Off' : 'Live' }}</span></div>
          <span v-if="shortUrl(l)" class="su">{{ shortUrl(l) }}</span><span class="mut">{{ l.file_ids.length ? l.file_ids.length + ' files' : 'Whole room' }} · {{ l.require_email ? 'email required' : 'no email' }} · {{ l.allow_download ? 'downloads on' : 'view only' }}{{ l.expires ? ' · until ' + l.expires : '' }}</span>
          <div class="ls"><span><b>{{ l.views }}</b> views</span><span><b>{{ l.viewers }}</b> people</span><span><b>{{ mins(l.seconds) }}</b> spent</span></div>
          <div class="row"><button class="link" @click="revoke(l, !l.revoked)">{{ l.revoked ? 'Turn on' : 'Turn off' }}</button><DeleteButton type="dr_link" :id="l.id" :name="l.name" link @deleted="refresh()" /></div></div>
          <EmptyState v-if="!roomLinks.length" card icon="link" title="No tracked links yet" text="Create a link for each investor to see what they view." /></div></div>
    </template>

    <template v-else-if="tab === 'round'">
      <div class="bar2"><span class="mut">One pipeline per raise, from first contact to money in.</span><button class="btn" @click="editRound()">New pipeline</button></div>
      <div class="plg"><NuxtLink v-for="p in data.pipelines" :key="p.id" :to="'/fundraising/pipelines/' + p.id" class="card plc"><div class="lh"><b>{{ p.name }}</b><span class="pill" :class="{ off: p.status !== 'open' }">{{ p.status === 'open' ? 'Open' : 'Closed' }}</span></div>
        <span class="am2">{{ money(p.committed, p.currency) }} <em>of {{ money(p.target, p.currency) }}</em></span><div class="bar"><i class="c" :style="{ width: pct(p.committed, p.target) + '%' }" /><i class="w" :style="{ width: pct(p.closed, p.target) + '%' }" /></div><span class="mut">{{ p.in_play }} investors in play · {{ money(p.closed, p.currency) }} closed</span></NuxtLink></div>
      <EmptyState v-if="!data.pipelines.length" card icon="pipeline" title="No pipelines yet" text="Create one for your raise and set the target."><button class="btn" @click="editRound()">New pipeline</button></EmptyState>
    </template>

    <template v-else-if="tab === 'memo'">
      <div class="bar2"><span class="mut">A memo for investors to read around your meeting.</span><button class="btn" @click="newMemo()">New memo</button></div>
      <div v-for="m in data.memos" :key="m.id" class="card mm"><NuxtLink :to="'/fundraising/memo/' + m.id" class="mt"><b>{{ m.title }}</b></NuxtLink><span class="mut">Edited {{ when(m.updated_at) }}</span><DeleteButton type="memo" :id="m.id" :name="m.title" link @deleted="refresh()" /></div>
      <EmptyState v-if="!data.memos.length" card icon="documents" title="Write your deal memo with AI" text="Add a few notes and AI drafts a memo with your financials."><button class="btn" @click="newMemo()">Start a memo</button></EmptyState>
    </template>

    <template v-else-if="tab === 'nda'">
      <div class="ndaroom"><AddToRoom kind="nda" label="Add our NDA to the data room" /></div>
      <div class="bar2"><span class="mut">Everyone who signed your NDA.</span><NuxtLink to="/settings?s=sharing" class="btn secondary">NDA settings</NuxtLink></div>
      <div class="box"><table v-if="data.ndas.length"><thead><tr><th style="text-align:left;padding:10px 14px;font-weight:400;color:var(--c-muted);font-size:12.5px">Signed by</th><th style="text-align:left;font-weight:400;color:var(--c-muted);font-size:12.5px">For</th><th style="text-align:left;font-weight:400;color:var(--c-muted);font-size:12.5px">Signed</th><th /></tr></thead><tbody><tr v-for="n in data.ndas" :key="n.id"><td><b>{{ n.name }}</b><span class="mut" style="display:block">{{ n.email }}{{ n.company ? ' · ' + n.company : '' }}</span></td><td class="mut">{{ n.scope === 'room' ? 'Data room' : n.scope === 'page' ? 'Investor page' : 'Updates' }}</td><td class="mut">{{ when(n.signed_at) }}</td><td class="n"><button class="link" @click="ndaView = n">View signed NDA</button> · <DeleteButton type="nda_sig" :id="n.id" :name="'the NDA signed by ' + n.name" link @deleted="refresh()" /></td></tr></tbody></table>
        <EmptyState v-else icon="sign" title="No NDAs signed yet" text="Turn on the NDA in Settings → Sharing &amp; branding." /></div>
    </template>
    <template v-else>
      <div class="bar2"><span class="mut">Your SAFEs and term sheets.</span><button class="btn" @click="newSafe()">Create a SAFE</button></div>
      <div v-if="held.items.length" class="box hs"><div class="hsh"><h3>SAFEs and notes on your cap table</h3><span class="mut">{{ heldOpen.length }} outstanding · {{ money(heldTotal, 'USD') }} · <NuxtLink to="/cap-table?t=convertibles">Open in the cap table</NuxtLink></span></div>
        <table data-nosearch><thead><tr><th>Investor</th><th>Terms</th><th class="n">Amount</th><th class="n">Owns once converted</th><th>Rights</th><th>Document</th></tr></thead>
          <tbody><tr v-for="x in held.items" :key="x.id" :class="{ off: x.status !== 'outstanding' }"><td><b>{{ x.investor }}</b><span class="mut">{{ x.issued_on }}{{ x.status !== 'outstanding' ? ' · ' + x.status : '' }}</span></td>
            <td>{{ x.kind === 'safe' ? (x.post_money ? 'Post-money SAFE' : 'Pre-money SAFE') : 'Convertible note' + (x.interest_pct ? ', ' + x.interest_pct + '%' : '') }}<span class="mut">{{ [x.valuation_cap ? money(x.valuation_cap, x.currency) + ' cap' : 'No cap', x.discount_pct ? x.discount_pct + '% discount' : '', x.mfn ? 'MFN' : '', x.maturity_on ? 'matures ' + x.maturity_on : ''].filter(Boolean).join(' · ') }}</span></td>
            <td class="n">{{ money(x.amount, x.currency) }}</td>
            <td class="n">{{ x.valuation_cap ? (x.kind === 'safe' && x.post_money ? (Math.round(x.amount / x.valuation_cap * 10000) / 100).toFixed(2) + '%' : '≈ ' + (Math.round(x.amount / (x.valuation_cap + x.amount) * 10000) / 100).toFixed(2) + '%') : '—' }}<span class="mut">{{ x.valuation_cap ? (x.kind === 'safe' && x.post_money ? 'at the cap' : 'estimate at the cap') : 'at the next round\'s price' }}</span></td>
            <td><span v-for="r in x.rights" :key="r" class="rc">{{ RL[r] ?? r }}</span><span v-if="!x.rights.length" class="mut">—</span></td>
            <td><template v-if="x.docs.length"><button v-for="d in x.docs" :key="d.document_id" class="lk dl" @click="openHeldDoc(d.document_id)">{{ d.title }}</button><span class="mut">{{ x.docs.some((d) => d.in_room) ? 'In the data room' + (x.docs.find((d) => d.round)?.round ? ' · ' + x.docs.find((d) => d.round)!.round : '') : 'Not in the data room' }}</span></template>
              <NuxtLink v-else :to="'/cap-table?t=convertibles'" class="mut">Attach the signed SAFE</NuxtLink></td></tr></tbody></table></div>
      <h3 v-if="held.items.length" class="dh">Drafted here</h3>
      <div class="box"><table v-if="data.safes.length"><tbody><tr v-for="s in data.safes" :key="s.id"><td><NuxtLink :to="'/fundraising/safe/' + s.id" class="t">{{ s.investor_name }}</NuxtLink><span class="mut">{{ s.safe_date }}</span></td><td>{{ money(s.amount, s.currency) }}</td><td class="mut">{{ s.valuation_cap ? money(s.valuation_cap, s.currency) + ' cap' : '' }}{{ s.discount ? ' · ' + s.discount + '% discount' : '' }}</td><td class="n"><DeleteButton type="safe" :id="s.id" :name="'SAFE for ' + s.investor_name" link @deleted="refresh()" /></td></tr></tbody></table>
        <EmptyState v-else icon="sign" title="No SAFEs yet" text="Create a SAFE term sheet in four steps."><button class="btn" @click="newSafe()">Create a SAFE</button></EmptyState></div>
    </template>

    <AppModal :open="!!ndaView" title="Signed NDA" wide @close="ndaView = null"><div v-if="ndaView" class="ndv"><div class="ndt" v-html="renderMarkdown(ndaView.nda_text)" /><div class="sg"><span>Signed electronically by</span><b class="sig">{{ ndaView.signature }}</b><span>{{ ndaView.name }} · {{ ndaView.email }}{{ ndaView.company ? ' · ' + ndaView.company : '' }} · {{ new Date(ndaView.signed_at).toLocaleString('en-GB') }}</span></div></div></AppModal>
    <AppModal :open="up.open" :title="'Upload to ' + (curRoom?.name ?? 'the data room')" @close="up.open = false">
      <div class="frm"><label class="chk"><input v-model="up.is_deck" type="checkbox"> This is our pitch deck</label>
        <template v-if="!up.is_deck"><label class="label">Put it in<select v-model="up.folder_id"><option v-for="x in destinations.filter((d) => d.room === curRoom?.name)" :key="x.id" :value="x.id">{{ x.label }}</option><option value="new">A new category…</option></select></label>
          <label v-if="up.folder_id === 'new' || !destinations.some((d) => d.room === curRoom?.name)" class="label">New category<input v-model="up.folder" maxlength="60" placeholder="e.g. Financials"></label></template>
        <DropZone multiple no-tip accept=".pdf,.pptx,.xlsx,.docx,.csv,.png,.jpg,.jpeg" :disabled="busy" :label="busy ? 'Uploading…' : ''" hint="PDF, PowerPoint, Excel, Word, CSV or images · or click to choose" @change="upload" /><p class="mut">Up to 50 MB per file. PDF views best.</p></div>
    </AppModal>
    <AppModal :open="lk.open" :title="lk.url ? 'Your link is ready' : 'Create a tracked link'" @close="lk.open = false">
      <div v-if="lk.url" class="frm"><p>Send this to {{ lk.name }}. You'll see what they open.</p><div class="cp"><input :value="lk.url" readonly><button class="btn" @click="copy(lk.url)">{{ copied === lk.url ? 'Copied' : 'Copy' }}</button></div></div>
      <form v-else id="lkf" class="frm" @submit.prevent="saveLink"><label class="label">Who is it for?<input v-model="lk.name" required maxlength="200" placeholder="e.g. Amara at Ventures Africa"></label>
        <label class="label">Short address (optional)<span class="sa"><span>{{ data.handle ? host + '/' + data.handle + '/' : aidi ? 'Set your page address on the Investor page' : 'Set your address in Settings → Sharing & branding' }}</span><input v-model="lk.slug" :disabled="!data.handle" maxlength="41" placeholder="bridge-deck"></span></label>
        <label class="label">What it shares<select v-model="lk.all"><option :value="true">The whole data room ({{ curRoom?.name }})</option><option :value="false">Chosen files only</option></select></label>
        <div v-if="!lk.all" class="pick"><label v-for="f in roomFiles" :key="f.id" class="chk"><input v-model="lk.file_ids" type="checkbox" :value="f.id"> {{ f.title }}</label></div>
        <label class="label">Link expires<select v-model.number="lk.days"><option :value="7">In 7 days</option><option :value="30">In 30 days</option><option :value="90">In 90 days</option><option :value="0">Never</option></select></label>
        <label class="chk"><input v-model="lk.require_email" type="checkbox"> Ask for the viewer's email</label><label class="chk"><input v-model="lk.allow_download" type="checkbox"> Allow downloads</label></form>
      <template #foot><template v-if="!lk.url"><button class="btn secondary" @click="lk.open = false">Cancel</button><button class="btn" type="submit" form="lkf" :disabled="busy">Create link</button></template><button v-else class="btn" @click="lk.open = false">Done</button></template>
    </AppModal>
    <AppModal :open="rd.open" :title="rd.id ? 'Edit pipeline' : 'New pipeline'" @close="rd.open = false">
      <form id="rdf" class="frm g2" @submit.prevent="saveRound"><label class="label">Pipeline name<input v-model="rd.name" required maxlength="120" list="pln"><datalist id="pln"><option v-for="n in ['Pre-seed', 'Seed', 'Series A', 'Series B', 'Bridge', 'Angel round', 'Strategic investors']" :key="n" :value="n" /></datalist></label>
        <label class="label">Instrument<select v-model="rd.instrument"><option value="safe">SAFE</option><option value="priced">Priced round</option><option value="convertible_note">Convertible note</option><option value="grant">Grants (non-dilutive)</option><option value="debt">Debt / loans</option><option value="mixed">Mixed (equity, grants and debt)</option></select></label>
        <label class="label">Currency<select v-model="rd.currency"><option value="USD">US dollar</option><option value="NGN">Naira</option></select></label>
        <label class="label">Target amount<input v-model="rd.target" inputmode="decimal" placeholder="e.g. 750000"></label>
        <p v-if="['grant', 'debt', 'mixed'].includes(rd.instrument)" class="mut w">{{ rd.instrument === 'grant' ? 'Grant stages: Researching, Preparing, Applied, Shortlisted, Awarded. No valuation or cap: grants do not dilute.' : rd.instrument === 'debt' ? 'Lender stages: Contacted, Credit review, Term sheet, Approved, Disbursed. Interest and tenor are set per lender.' : 'Set each investor as SAFE, priced, note, grant or debt. Only equity goes onto the cap table.' }}</p>
        <label v-else-if="rd.instrument !== 'priced'" class="label">Post-money valuation cap<input v-model="rd.valuation_cap" inputmode="decimal"></label><label v-else class="label">Pre-money valuation<input v-model="rd.pre_money" inputmode="decimal"></label>
        <label v-if="!['priced', 'grant', 'debt', 'mixed'].includes(rd.instrument)" class="label">Discount (%)<select v-model="rd.discount"><option value="">None</option><option v-for="d in [10, 15, 20, 25]" :key="d" :value="d">{{ d }}%</option></select></label>
        <label class="label">Target close<input v-model="rd.target_close" type="date"></label><label class="label">Status<select v-model="rd.status"><option value="open">Open</option><option value="closed">Closed</option></select></label></form>
      <template #foot><button class="btn secondary" @click="rd.open = false">Cancel</button><button class="btn" type="submit" form="rdf" :disabled="busy">Save</button></template>
    </AppModal>
    <AppModal :open="inv.open" :title="inv.id ? inv.name : 'Add an investor'" @close="inv.open = false">
      <form id="invf" class="frm g2" @submit.prevent="saveInv"><label class="label">Name<input v-model="inv.name" required maxlength="200"></label><label class="label">Firm<input v-model="inv.firm" maxlength="200"></label>
        <label class="label">Email<input v-model="inv.email" type="email" maxlength="254"></label><label class="label">Stage<select v-model="inv.stage"><option v-for="[s, l] in STAGES" :key="s" :value="s">{{ l }}</option></select></label>
        <label class="label">Amount<input v-model="inv.amount" inputmode="decimal"></label><span />
        <label class="label w">Notes<textarea v-model="inv.notes" rows="3" maxlength="2000" /></label></form>
      <template #foot><button v-if="false" class="btn secondary" @click="safeFromInv">Create their SAFE</button><span class="sp" /><button class="btn secondary" @click="inv.open = false">Cancel</button><button class="btn" type="submit" form="invf" :disabled="busy">Save</button></template>
    </AppModal>
    <AppModal :open="sf.open" title="Create a SAFE" @close="sf.open = false">
      <ol class="st"><li v-for="(s, i) in ['Investor', 'Terms', 'Company', 'Review']" :key="s" :class="{ on: sf.step === i + 1, ok: sf.step > i + 1 }"><span>{{ sf.step > i + 1 ? '✓' : i + 1 }}</span>{{ s }}</li></ol>
      <div v-if="sf.step === 1" class="frm"><label class="label">Investor name<input v-model="sf.investor_name" required maxlength="200" placeholder="Person or fund"></label><label class="label">Investor email<input v-model="sf.investor_email" type="email"></label>
        <div class="g2"><label class="label">Amount<input v-model="sf.amount" inputmode="decimal"></label><label class="label">Currency<select v-model="sf.currency"><option value="USD">US dollar</option><option value="NGN">Naira</option></select></label></div></div>
      <div v-else-if="sf.step === 2" class="frm"><div class="g2"><label class="label">Post-money valuation cap<input v-model="sf.valuation_cap" inputmode="decimal" placeholder="e.g. 8000000"></label><label class="label">Discount<select v-model="sf.discount"><option value="">None</option><option v-for="d in [10, 15, 20, 25]" :key="d" :value="d">{{ d }}%</option></select></label></div>
        <label class="chk"><input v-model="sf.mfn" type="checkbox"> Most favoured nation (MFN)</label><label class="chk"><input v-model="sf.pro_rata" type="checkbox"> Pro rata rights side letter</label>
        <p v-if="sf.valuation_cap && sf.amount" class="hint">The investor would own about <b>{{ Math.round((Number(sf.amount) / Number(sf.valuation_cap)) * 10000) / 100 }}%</b> at conversion, before later dilution.</p></div>
      <div v-else-if="sf.step === 3" class="frm"><label class="label">Company legal name<input v-model="sf.company_name" required maxlength="200"></label><label class="label">State of incorporation<select v-model="sf.company_state"><option>Delaware</option><option>Wyoming</option><option>California</option><option>New York</option><option>Other</option></select></label>
        <div class="g2"><label class="label">Signed by<input v-model="sf.signatory_name" required maxlength="200"></label><label class="label">Title<select v-model="sf.signatory_title"><option>Chief Executive Officer</option><option>President</option><option>Founder</option><option>Managing Member</option></select></label></div><label class="label">Date<input v-model="sf.safe_date" type="date"></label></div>
      <div v-else class="frm"><div class="rv"><span>Investor</span><b>{{ sf.investor_name }}</b><span>Amount</span><b>{{ money(Number(sf.amount), sf.currency) }}</b><span>Valuation cap</span><b>{{ sf.valuation_cap ? money(Number(sf.valuation_cap), sf.currency) + ' post-money' : 'None' }}</b><span>Discount</span><b>{{ sf.discount ? sf.discount + '%' : 'None' }}</b><span>MFN / pro rata</span><b>{{ sf.mfn ? 'MFN' : 'No MFN' }} · {{ sf.pro_rata ? 'Pro rata side letter' : 'No pro rata' }}</b><span>Company</span><b>{{ sf.company_name }} ({{ sf.company_state }})</b></div>
        <p class="hint">Based on the post-money SAFE. Not legal advice; have a lawyer review it and sign the official form.</p></div>
      <template #foot><button v-if="sf.step > 1" class="btn secondary" @click="sf.step--">Back</button><span class="sp" /><button v-if="sf.step < 4" class="btn" :disabled="(sf.step === 1 && (!sf.investor_name || !sf.amount)) || (sf.step === 3 && (!sf.company_name || !sf.signatory_name))" @click="sf.step++">Continue</button><button v-else class="btn" :disabled="busy" @click="saveSafe">Create SAFE</button></template>
    </AppModal>
    <AppModal :open="fromDeck.open" title="Add a deck to the data room" @close="fromDeck.open = false">
      <div v-if="myDecks?.decks.length" class="adk"><label class="label">Deck<select v-model="fromDeck.deck_id"><option v-for="d in myDecks.decks" :key="d.id" :value="d.id">{{ d.title }}{{ d.primary_deck ? ' ★' : '' }}</option></select></label>
        <label class="chk"><input v-model="fromDeck.is_deck" type="checkbox"> This is our pitch deck (shown first)</label>
        <p class="mut">Stays in sync with the latest version in Decks.</p><p v-if="fromDeck.msg" class="error">{{ fromDeck.msg }}</p></div>
      <p v-else class="mut">You have no decks yet. <NuxtLink to="/decks">Upload one in Decks</NuxtLink> first.</p>
      <template #foot><button class="btn secondary" @click="fromDeck.open = false">Cancel</button><button class="btn" :disabled="!fromDeck.deck_id || fromDeck.busy" @click="addDeck">Add to data room</button></template>
    </AppModal>
    <AppModal :open="genDoc.open" :title="'Add a document made in ' + $biz" @close="genDoc.open = false">
      <div class="adk"><label class="label">Type<select v-model="genDoc.kind" @change="genDoc.id = ''"><option value="safe">SAFE (with side letters)</option><option value="memo">Deal memo</option><option value="nda">Our NDA</option><option value="update">Investor update or report</option><option v-if="gens?.forecasts?.length" value="forecast">Forecast (financial model)</option><option v-if="gens?.captables?.length" value="captable">Cap table</option><option v-if="gens?.captables?.length" value="proforma">Pro forma cap table (positions and values)</option></select></label>
        <label v-if="genDoc.kind !== 'nda'" class="label">Document<select v-model="genDoc.id"><option value="" disabled>{{ genList.length ? 'Choose' : 'None yet' }}</option><option v-for="g in genList" :key="g.id" :value="g.id">{{ g.title }}</option></select></label>
        <p v-else class="mut">{{ gens?.nda ? 'Adds your NDA text as a PDF ready to sign.' : 'Set up your NDA in the NDAs tab first.' }}</p>
        <label v-if="genDoc.kind === 'forecast'" class="label">Format<select v-model="genDoc.format"><option value="pdf">PDF (summary, quarterly P&amp;L and cash)</option><option value="xlsx">Excel model (monthly, all three cases)</option></select></label>
        <p class="mut">It is added as {{ genDoc.kind === 'forecast' && genDoc.format === 'xlsx' ? 'an Excel file' : 'a PDF' }}, a snapshot of today.{{ genDoc.kind === 'proforma' ? ' Valued at your latest share price.' : '' }}</p><p v-if="genDoc.msg" class="error">{{ genDoc.msg }}</p></div>
      <template #foot><button class="btn secondary" @click="genDoc.open = false">Cancel</button><button class="btn" :disabled="genDoc.busy || (genDoc.kind !== 'nda' && !genDoc.id) || (genDoc.kind === 'nda' && !gens?.nda)" @click="addGen">{{ genDoc.busy ? 'Adding…' : 'Add to data room' }}</button></template>
    </AppModal>
    <AppModal :open="rm.open" :title="rm.id ? 'Data room settings' : 'New data room'" @close="rm.open = false">
      <form id="rmf" class="frm" @submit.prevent="saveRoom"><label class="label">Name<input v-model="rm.name" required maxlength="120" placeholder="e.g. Seed round, Board pack, Bank diligence"></label>
        <label class="label">Note (optional)<input v-model="rm.description" maxlength="500" placeholder="What this room is for"></label>
        <label class="chk"><input v-model="rm.financing" type="checkbox"> File cap table documents here (SAFEs, notes, share purchase agreements, certificates)</label>
        <label v-if="rm.financing" class="label">Under the category<input v-model="rm.financing_folder" maxlength="60" placeholder="Leave empty for one category per round (Seed, Common…)"><span class="mut">With a category, each round gets a sub-folder inside it. Only one room receives them; choosing this room moves the setting here. Documents already filed stay where they are.</span></label>
        <p class="mut">Each room has its own files and links.</p><p v-if="rm.msg" class="error">{{ rm.msg }}</p></form>
      <template #foot><button class="btn secondary" @click="rm.open = false">Cancel</button><button class="btn" type="submit" form="rmf">{{ rm.id ? 'Save' : 'Create data room' }}</button></template>
    </AppModal>
    <AppModal :open="mv.open" title="Move a file" @close="mv.open = false">
      <form id="mvf" class="frm" @submit.prevent="saveMove"><p class="mut">{{ mv.title }}</p>
        <label class="label">Move to<select v-model="mv.dest" required><optgroup v-for="r in data.rooms" :key="r.id" :label="r.name"><option v-for="x in destinations.filter((d) => d.room === r.name)" :key="x.id" :value="x.id">{{ x.label }}</option></optgroup></select></label>
        <p class="mut">Need a new folder? Add it with + Category or + Sub-folder, then move the file. A file moved to another room leaves this room's tracked links.</p><p v-if="mv.msg" class="error">{{ mv.msg }}</p></form>
      <template #foot><button class="btn secondary" @click="mv.open = false">Cancel</button><button class="btn" type="submit" form="mvf" :disabled="mv.busy || !mv.dest">{{ mv.busy ? 'Moving…' : 'Move' }}</button></template>
    </AppModal>
    <AppModal :open="rn.open" title="Rename a file" @close="rn.open = false">
      <form id="rnf" class="frm" @submit.prevent="saveRename"><label class="label">Name<input v-model="rn.title" maxlength="200" required></label><p class="mut">The name investors see in the data room. The file itself doesn't change.</p><p v-if="rn.msg" class="error">{{ rn.msg }}</p></form>
      <template #foot><button class="btn secondary" @click="rn.open = false">Cancel</button><button class="btn" type="submit" form="rnf" :disabled="rn.busy || !rn.title.trim()">{{ rn.busy ? 'Saving…' : 'Save' }}</button></template>
    </AppModal>
    <AppModal :open="nf.open" :title="nf.link ? 'Link to a folder' : nf.parent ? 'New sub-folder in ' + (data.folders.find((x) => x.id === nf.parent)?.name ?? '') : 'New category'" @close="nf.open = false">
      <form id="nff" class="frm" @submit.prevent="saveNew"><label class="label">{{ nf.link ? 'Name in the menu' : 'Name' }}<input v-model="nf.name" maxlength="60" required :placeholder="nf.link ? 'e.g. Bank statements' : nf.parent ? 'e.g. US company' : 'e.g. Governing documents'"></label>
        <template v-if="nf.link"><label class="label">Folder link<input v-model="nf.url" type="url" maxlength="2000" required placeholder="https://drive.google.com/drive/folders/…"></label>
          <label class="label">Inside<select v-model="nf.parent"><option value="">The menu (top level)</option><option v-for="x in destinations.filter((d) => d.room === curRoom?.name)" :key="x.id" :value="x.id">{{ x.label }}</option></select></label>
          <p class="mut">Google Drive, Dropbox, OneDrive or any web link. Share the folder with anyone who has the link; investors leave {{ $biz }} when they open it, and the open shows in your activity.</p></template>
        <p v-if="nf.msg" class="error">{{ nf.msg }}</p></form>
      <template #foot><button class="btn secondary" @click="nf.open = false">Cancel</button><button class="btn" type="submit" form="nff" :disabled="nf.busy">{{ nf.busy ? 'Adding…' : 'Add' }}</button></template>
    </AppModal>
    <AppModal :open="fe.open" :title="(fe.act === 'move' ? 'Move ' : fe.act === 'own' ? 'Make a data room of ' : fe.f?.link_url ? 'Edit link: ' : 'Rename ') + (fe.f?.name ?? '')" @close="fe.open = false">
      <form v-if="fe.f" id="fef" class="frm" @submit.prevent="saveFolder">
        <p v-if="fe.act === 'own'" class="mut">A new data room called “{{ fe.f.name }}”, with everything in it. Its sub-folders become the categories there.</p>
        <template v-if="fe.act === 'rename'"><label class="label">Name<input v-model="fe.name" maxlength="60" required></label><label v-if="fe.f.link_url" class="label">Folder link<input v-model="fe.url" type="url" maxlength="2000" required></label></template>
        <label v-if="fe.act === 'move'" class="label">Move to<select v-model="fe.dest" required><optgroup v-for="r in data.rooms" :key="r.id" :label="r.name"><option v-for="x in feDest.filter((d) => d.room === r.name)" :key="x.id" :value="x.id">{{ x.label === 'Top level' ? 'Top level of ' + r.name : 'Inside ' + x.label }}</option></optgroup></select></label>
        <p v-if="fe.act === 'move' || fe.act === 'own'" class="mut">Files that leave this room drop out of its tracked links.</p><p v-if="fe.msg" class="error">{{ fe.msg }}</p></form>
      <template #foot><button class="btn secondary" @click="fe.open = false">Cancel</button><button class="btn" :class="{ danger: fe.act === 'delete' }" type="submit" form="fef" :disabled="fe.busy">{{ fe.busy ? 'Saving…' : fe.act === 'rename' ? 'Save' : fe.act === 'move' ? 'Move' : 'Make it a data room' }}</button></template>
    </AppModal>
    <AppModal :open="mg.open" :title="'Merge ' + (curRoom?.name ?? '') + ' into another room'" @close="mg.open = false">
      <form id="mgf" class="frm" @submit.prevent="saveMerge"><p class="mut">Its files become part of the room you choose, and this room closes.</p><label class="label">Merge into<select v-model="mg.into"><option v-for="r in data.rooms.filter((x) => x.id !== curRoom?.id)" :key="r.id" :value="r.id">{{ r.name }}</option></select></label>
        <label class="chk"><input v-model="mg.as_category" type="radio" :value="true"> All its files under one category, “{{ curRoom?.name }}”</label>
        <label class="chk"><input v-model="mg.as_category" type="radio" :value="false"> Keep the categories they have now</label>
        <p class="mut">Its tracked links move too and keep working.</p><p v-if="mg.msg" class="error">{{ mg.msg }}</p></form>
      <template #foot><button class="btn secondary" @click="mg.open = false">Cancel</button><button class="btn" type="submit" form="mgf" :disabled="mg.busy || !mg.into">{{ mg.busy ? 'Merging…' : 'Merge' }}</button></template>
    </AppModal>
    <AppModal :open="wd.open" :title="wd.id ? 'Edit document' : 'Write a document'" wide @close="wd.open = false">
      <div class="frm"><div class="g2"><label class="label">Title<input v-model="wd.title" maxlength="160" placeholder="e.g. Company overview"></label><label class="label">Category<input v-model="wd.folder" list="dr-cats2" maxlength="60" placeholder="e.g. Company"></label><datalist id="dr-cats2"><option v-for="c in catsIn(curRoom?.id ?? '')" :key="c" :value="c" /></datalist></div>
        <ClientOnly><RichEditor v-if="!wd.busy || wd.body" v-model="wd.body" :min-height="380" :max-length="200000" placeholder="Write your document…" /></ClientOnly>
        <p class="mut">Saved into {{ curRoom?.name ?? 'the data room' }} as a PDF. You can edit it any time.</p><p v-if="wd.msg" class="error">{{ wd.msg }}</p></div>
      <template #foot><button class="btn secondary" @click="wd.open = false">Cancel</button><button class="btn" :disabled="wd.busy || !wd.title.trim()" @click="saveWrite">{{ wd.busy ? 'Saving…' : 'Save to data room' }}</button></template>
    </AppModal>
  </section>
</template>

<style scoped>
.rms { display: flex; gap: 20px; border-bottom: 1px solid var(--c-rule); margin-bottom: 14px; overflow-x: auto; } .rms button { background: none; border: 0; border-bottom: 2px solid transparent; padding: 8px 0; font: inherit; font-size: 14px; color: var(--c-muted); cursor: pointer; white-space: nowrap; } .rms button.on { color: var(--c-navy); border-bottom-color: var(--c-navy); font-weight: 500; } .rms em { font-style: normal; font-size: 12px; margin-left: 6px; color: var(--c-muted); } .rms .nr { color: var(--c-blue-deep); }
.rmh { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; } .rmh h2 { margin: 0 0 2px; font-size: 22px; }
.ov { margin-bottom: 12px; padding: 0; } .ovh { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 16px 18px; border-bottom: 1px solid var(--c-rule); } .ovh h2 { margin: 4px 0 0; font-size: 28px; } .ovh h2 em { font-style: normal; font-size: 14px; color: var(--c-muted); font-family: var(--font-body); }
.ovr { display: grid; grid-template-columns: minmax(180px, 1.2fr) minmax(200px, 1.4fr) 130px; gap: 16px; align-items: center; padding: 12px 18px; border-bottom: 1px solid var(--c-rule); text-decoration: none; color: var(--c-ink); } .ovr:last-child { border-bottom: 0; } .ovr:hover { background: #fafaf8; }
.ovn .pill { margin-left: 8px; font-weight: 400; } .ovn, .ovb, .ovs { display: flex; flex-direction: column; gap: 4px; min-width: 0; } .ovn em, .ovb em, .ovs em { font-style: normal; font-size: 12.5px; color: var(--c-muted); } .ovs { text-align: right; font-size: 14px; }
@media (max-width: 720px) { .ovr { grid-template-columns: 1fr; } .ovs { text-align: left; } }
.hd { display: flex; justify-content: space-between; align-items: end; gap: 12px; flex-wrap: wrap; } .hd h1 { margin: 0; } .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.tabs { display: flex; gap: 22px; border-bottom: 1px solid var(--c-rule); margin: 14px 0 16px; } .tabs button { background: none; border: 0; padding: 10px 0; font: inherit; color: var(--c-muted); cursor: pointer; border-bottom: 2px solid transparent; } .tabs .on { color: var(--c-navy); border-bottom-color: var(--c-navy); font-weight: 500; }
.rh { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 12px; flex-wrap: wrap; } .rh > div:first-child { flex: 1; min-width: 280px; display: flex; flex-direction: column; gap: 6px; } .rh h2 { margin: 0; font-size: 34px; } .rh h2 em { font-style: normal; font-size: 15px; color: var(--c-muted); font-family: var(--font-body); }
.bar { height: 8px; background: var(--c-paper-2); position: relative; } .bar i { position: absolute; left: 0; top: 0; bottom: 0; } .bar i.c { background: #9fb6d9; } .bar i.w { background: var(--c-navy); }
.act { display: flex; flex-direction: column; } .acth { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-bottom: 4px; } .acth h3 { margin: 0; } .acth .mut { font-size: 13px; }
.ag { display: grid; grid-template-columns: 36px minmax(0, 1fr); gap: 12px; padding: 14px 0; border-bottom: 1px solid var(--c-rule); } .ag:last-child { border-bottom: 0; padding-bottom: 2px; }
.av { width: 36px; height: 36px; background: #e6eef6; color: var(--c-navy); font-size: 13px; font-weight: 600; display: grid; place-items: center; letter-spacing: .02em; }
.agb { display: flex; flex-direction: column; gap: 3px; min-width: 0; } .agt { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; } .agt b { font-weight: 600; font-size: 14.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; } .agw { font-size: 12.5px; color: var(--c-muted); white-space: nowrap; flex: none; }
.ags { font-size: 13px; color: var(--c-muted); } .agf { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.fc { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; background: #f6f5f1; border: 1px solid var(--c-rule); padding: 4px 8px; font-size: 12.5px; color: #3b414b; } .fc svg { width: 13px; height: 13px; flex: none; color: var(--c-blue-deep); } .fc em { font-style: normal; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; } .fc i { font-style: normal; color: var(--c-muted); } .fc.more { color: var(--c-muted); }
.act0 { display: flex; align-items: center; gap: 12px; padding: 12px 0 2px; } .act0 p { margin: 0; }
.two { display: grid; grid-template-columns: 1.3fr 1fr; gap: 14px; } h3 { margin: 0 0 10px; font-size: 18px; } .li { display: flex; justify-content: space-between; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--c-rule); font-size: 13.5px; } .li em { font-style: normal; color: var(--c-muted); }
.nx { display: flex; flex-direction: column; gap: 2px; text-align: left; width: 100%; background: var(--c-paper-2); border: 0; padding: 12px 14px; margin-bottom: 8px; font: inherit; cursor: pointer; } .nx:hover { background: var(--c-signal-soft); } .nx span { font-size: 12.5px; color: var(--c-muted); }
.cta { text-align: center; padding: 28px; margin-bottom: 12px; } .cta p { color: var(--c-ink-soft); max-width: 480px; margin: 6px auto 14px; }
.bar2 { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; } .fold { margin-bottom: 10px; padding: 12px 14px; } .flh { display: flex; justify-content: space-between; align-items: center; gap: 10px; } .flh .btn.sm, .rma .btn.sm { padding: 5px 10px; font-size: 12.5px; } .rma { display: flex; align-items: center; gap: 8px; }
.fhd { display: flex; justify-content: space-between; align-items: center; gap: 10px; } .fhd h3 { margin: 0; } .fhd .btn.sm { padding: 5px 10px; font-size: 12.5px; } .dtop { border: 1.5px dashed var(--c-rule-strong); padding: 10px 12px; font-size: 12.5px; color: var(--c-muted); margin: 4px 0 10px; } .dtop.over { border-color: var(--c-blue-deep); background: #f5f8fb; color: var(--c-blue-deep); }
.acts { display: flex; flex-direction: column; gap: 8px; } .acts label { display: grid; grid-template-columns: 20px 1fr; gap: 2px 8px; border: 1px solid var(--c-rule); padding: 10px 12px; cursor: pointer; font-size: 13.5px; } .acts label.on { border-color: var(--c-navy); background: #f5f8fb; } .acts input { grid-row: span 2; margin: 3px 0 0; } .acts span { color: var(--c-muted); font-size: 12.5px; } .fl em { font-style: normal; font-weight: 400; margin-left: 6px; } .fin { margin-left: 8px; font-size: 11px; letter-spacing: 0; text-transform: none; background: #e6eef6; color: var(--c-navy); padding: 1px 7px; font-weight: 500; }
.fl { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--c-muted); }
.fi { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--c-rule); } .fi:last-child { border-bottom: 0; } .ic { width: 34px; height: 38px; display: grid; place-items: center; background: var(--c-signal-soft); color: var(--c-blue-deep); font-size: 10px; font-weight: 700; flex: none; } .ft { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 14px; } .ft em { font-style: normal; font-size: 12px; color: var(--c-muted); }
.lnk { margin-bottom: 10px; display: flex; flex-direction: column; gap: 6px; } .lnk.dead { opacity: .6; } .lh { display: flex; justify-content: space-between; gap: 8px; } .ls { display: flex; gap: 16px; font-size: 13px; color: var(--c-ink-soft); } .ls b { color: var(--c-ink); }
.pill { font-size: 12px; padding: 2px 8px; background: var(--c-signal-soft); color: var(--c-navy); } .pill.off { background: var(--c-paper-2); color: var(--c-muted); }
.pipe { display: grid; grid-template-columns: repeat(7, minmax(150px, 1fr)); gap: 8px; overflow-x: auto; padding-bottom: 6px; } .col { background: var(--c-paper-2); padding: 8px; min-height: 200px; } .ch { display: block; font-size: 12px; font-weight: 600; color: var(--c-ink-soft); margin-bottom: 8px; } .ch em { font-style: normal; color: var(--c-muted); font-weight: 400; }
.ic2 { padding: 10px; margin-bottom: 6px; display: flex; flex-direction: column; gap: 3px; cursor: pointer; } .ic2:hover { border-color: var(--c-navy); } .am { font-size: 13px; font-weight: 600; } .am em { font-style: normal; font-weight: 400; color: var(--c-muted); } .ic2 select { font: inherit; font-size: 12px; padding: 3px; border: 1px solid var(--c-rule); margin-top: 4px; }
.plg { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 10px; } .plc { display: flex; flex-direction: column; gap: 8px; text-decoration: none; color: var(--c-ink); } .plc:hover { border-color: var(--c-navy); } .am2 { font-size: 22px; font-weight: 600; } .am2 em { font-style: normal; font-size: 13px; color: var(--c-muted); font-weight: 400; }
.sa { display: flex; align-items: center; border: 1px solid var(--c-rule-strong); } .sa span { padding: 0 8px; font-size: 12.5px; color: var(--c-muted); background: var(--c-paper-2); align-self: stretch; display: flex; align-items: center; } .sa input { border: 0; flex: 1; } .su { font-family: ui-monospace, Menlo, monospace; font-size: 12.5px; color: var(--c-blue-deep); }
.ndv .ndt :deep(p) { margin: 0 0 8px; } .ndv .ndt { font-family: inherit; font-size: 13.5px; line-height: 1.6; background: var(--c-paper-2); padding: 14px; max-height: calc(var(--vh100) / 2); overflow-y: auto; } .sg { display: flex; flex-direction: column; gap: 4px; margin-top: 12px; } .sg span { font-size: 12.5px; color: var(--c-muted); } .sig { font-family: 'Brush Script MT', cursive; font-size: 30px; font-weight: 400; color: var(--c-navy); }
.mm .mt { flex: 1; color: var(--c-ink); text-decoration: none; } .mm { align-items: center; gap: 14px; }
.mm { display: flex; justify-content: space-between; gap: 10px; margin-bottom: 8px; text-decoration: none; color: var(--c-ink); } .mm:hover { border-color: var(--c-navy); }
.box { background: #fff; border: 1px solid var(--c-rule); } table { width: 100%; border-collapse: collapse; } td { padding: 12px 14px; border-bottom: 1px solid var(--c-rule); font-size: 14px; } .t { font-weight: 600; display: block; } .n { text-align: right; } .none { padding: 18px; color: var(--c-muted); margin: 0; }
.hs .lk { background: none; border: 0; padding: 0; font: inherit; color: var(--c-blue-deep); cursor: pointer } .hs { margin-bottom: 16px } .hsh { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 14px 16px 6px; flex-wrap: wrap } .hsh h3 { margin: 0; font-size: 16px } .hs table td .mut { display: block; font-size: 12.5px } .hs th { text-align: left; font-weight: 400; font-size: 12.5px; color: var(--c-muted); padding: 8px 14px; border-bottom: 1px solid var(--c-rule) } .hs th.n { text-align: right } .hs tr.off td { color: var(--c-muted) } .rc { display: inline-block; font-size: 11.5px; padding: 1px 6px; margin: 0 4px 3px 0; background: var(--c-paper-2) } .dl { display: block; text-align: left; font-size: 13px } .dh { font-size: 15px; margin: 4px 0 8px }
.frm { display: flex; flex-direction: column; gap: 12px; } .g2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; } .w { grid-column: 1 / -1; } label.label { display: flex; flex-direction: column; gap: 6px; }
input, select, textarea { font: inherit; font-size: 14px; padding: 9px 10px; border: 1px solid var(--c-rule-strong); background: #fff; } .chk { display: flex; gap: 8px; align-items: center; font-size: 14px; } .chk input { width: auto; }
.upl { position: relative; overflow: hidden; align-self: flex-start; } .upl input { position: absolute; inset: 0; opacity: 0; cursor: pointer; } .pick { max-height: 180px; overflow-y: auto; border: 1px solid var(--c-rule); padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.cp { display: flex; gap: 8px; } .cp input { flex: 1; } .st { display: flex; gap: 16px; list-style: none; padding: 0; margin: 0 0 16px; font-size: 13px; color: var(--c-muted); } .st li { display: flex; gap: 6px; align-items: center; } .st span { width: 22px; height: 22px; display: grid; place-items: center; border: 1px solid var(--c-rule-strong); font-size: 12px; } .st .on { color: var(--c-navy); font-weight: 500; } .st .on span { background: var(--c-navy); color: #fff; border-color: var(--c-navy); } .st .ok span { color: var(--c-ok); border-color: var(--c-ok); }
.rv { display: grid; grid-template-columns: 140px 1fr; gap: 8px 12px; font-size: 14px; } .rv span { color: var(--c-muted); } .rv b { font-weight: 500; } .hint { font-size: 13px; color: var(--c-ink-soft); background: var(--c-paper-2); padding: 10px 12px; margin: 0; } .sp { flex: 1; }
.mut { color: var(--c-muted); font-size: 13px; } .link { background: none; border: 0; padding: 0; font: inherit; color: var(--c-blue-deep); cursor: pointer; } .error { color: var(--c-danger); } .ok { color: var(--c-ok); }
@media (max-width: 1000px) { .two, .g2 { grid-template-columns: 1fr; } }
.adk { display: flex; flex-direction: column; gap: 10px; } .adk select { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); }
.ndaroom { margin: 0 0 12px; }
.nx.fnd { text-decoration: none; color: inherit; background: var(--c-signal-soft); } .nx.fnd b { color: var(--c-blue-deep); }
</style>
