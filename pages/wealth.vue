<script setup lang="ts">
// Investments & AUM: family net worth, Aidi Wealth AUM and client assets, venture positions, real estate and liabilities.
useHead({ title: 'Investments & AUM' })
interface R { wm_client_id?: string | null; wm_client?: string | null; id: string; entity_id: string | null; entity: string | null; client_name: string | null; section: string; category: string; name: string; platform: string | null; currency: string; cost: string | null; current_value: string | null; realized: string | null; ownership_pct: string | null; status: string; as_of: string | null; notes: string | null; meta: Record<string, unknown>; in_nav: boolean; in_aum: boolean }
interface T { assets: number; liabilities: number; nav: number; mgmtNav: number; wealthAum: number; clientAssets: number; ventureCost: number; ventureValue: number; ventureRealized: number; realEstate: number; flags: number }
// Fetched together, not one after another (each wait is a round trip to the server).
const [__p868_0, __p868_1, __p868_2, __p868_3] = await Promise.all([
  useFetch<{ companies: { id: string; name: string }[]; rows: R[]; totals: T; byCat: Record<string, number> }>('/api/wealth'),
  useFetch<{ id: string; name: string }[]>('/api/entities'),
  useFetch<{ id: string; name: string; country: string }[]>('/api/wm/clients/list', { key: 'wm-clients-list', default: () => [] }),
  useFetch<{ roles: string[] }>('/api/auth/me', { key: 'me' })])
const { data, refresh } = __p868_0
const { data: entities } = __p868_1
const { data: wmClients } = __p868_2
const { data: me } = __p868_3
const canEdit = computed(() => !!me.value?.roles?.some((r) => ['admin', 'gp'].includes(r)))
const CAT: Record<string, string> = { venture: 'Venture', private_stake: 'Private stakes', secondaries: 'Secondaries', public_securities: 'Public securities', fund: 'Funds', bonds: 'Bonds & bills', retirement: 'Retirement', cash: 'Cash', crypto: 'Digital assets', precious_metals: 'Precious metals', real_estate: 'Real estate', other: 'Other', liability: 'Liabilities' }
const SEC: [string, string, string][] = [['family', 'Family net worth', 'What the family owns across the group, less liabilities (conservative basis).'], ['wealth', 'Aidi Wealth: Main Fund', 'The family\'s own account at Aidi Wealth (The Gbolade Family). Also counted in family net worth.'], ['client', 'Aidi Wealth: client assets', 'Third-party assets advised or managed by Aidi Wealth. Not part of family net worth.'], ['venture', 'Venture positions', 'Aidi Angel Fund portfolio, by company (full positions).'], ['real_estate', 'Real estate', 'Property interests and estimated market values.']]
const tab = ref('family'); const onlyFlags = ref(false)
// Sold positions stay on record (for gains and history) but are hidden unless asked for.
const showSold = ref(false)
// Millions written as 2.00M by hand: the server and the browser shorten numbers differently.
const usd = (v: number | string | null, c = 'USD') => { if (v === null || v === '') return '—'; const n = Number(v), big = Math.abs(n) >= 1e6
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: c, minimumFractionDigits: big ? 2 : 0, maximumFractionDigits: big ? 2 : 0 }).format(big ? n / 1e6 : n) + (big ? 'M' : '') }
const inTab = computed(() => (data.value?.rows ?? []).filter((r) => (tab.value === 'family' ? r.in_nav || (r.category === 'liability' && r.section === 'family') : r.section === tab.value) && (!onlyFlags.value || /FLAG:/.test(r.notes ?? ''))))
const soldN = computed(() => inTab.value.filter((r) => r.status === 'sold').length)
const list = computed(() => inTab.value.filter((r) => showSold.value || r.status !== 'sold'))
const groups = computed(() => { const m = new Map<string, R[]>(); for (const r of list.value) { const k = r.category === 'liability' ? 'liability' : r.category; if (!m.has(k)) m.set(k, []); m.get(k)!.push(r) } return [...m.entries()].sort((a, b) => (a[0] === 'liability' ? 1 : b[0] === 'liability' ? -1 : 0)) })
const mix = computed(() => Object.entries(data.value?.byCat ?? {}).filter(([, v]) => v > 0).map(([k, v]) => ({ label: CAT[k] ?? k, value: Math.round(v) })))
const flagText = (n: string | null) => (n ?? '').split('FLAG:').slice(1).map((s) => s.trim()).filter(Boolean)
const plain = (n: string | null) => (n ?? '').split('FLAG:')[0]!.trim()
const blank = () => ({ book_from: '' as string, wm_client_id: null as string | null, last_valuation: '' as string | number, cap: null as number | null, id: '', entity_id: '' as string | null, client_name: '', section: tab.value, category: tab.value === 'venture' ? 'venture' : tab.value === 'real_estate' ? 'real_estate' : 'other', name: '', platform: '', currency: 'USD', cost: '' as string | number, current_value: '' as string | number, realized: '' as string | number, ownership_pct: '' as string | number, status: 'active', as_of: new Date().toISOString().slice(0, 10), notes: '', in_nav: tab.value !== 'client' && tab.value !== 'venture' && tab.value !== 'real_estate', in_aum: true })
const f = reactive(blank()); const open = ref(false); const msg = ref('')
function edit(r?: R) { Object.assign(f, blank(), r ? { last_valuation: (r.meta?.last_valuation as number | undefined) ?? '', cap: (r.meta?.post_money_cap as number | undefined) ?? null, ...r, book_from: r.meta?.book_company ? 'company:' + r.meta.book_company : r.meta?.book_entity ? 'entity:' + r.meta.book_entity : '', entity_id: r.entity_id ?? '', client_name: r.client_name ?? '', platform: r.platform ?? '', cost: r.cost ?? '', current_value: r.current_value ?? '', realized: r.realized ?? '', ownership_pct: r.ownership_pct ?? '', as_of: r.as_of ?? '', notes: r.notes ?? '' } : {}); open.value = true; msg.value = '' }
function markToValuation() { if (f.cap && Number(f.cost) > 0 && Number(f.last_valuation) > 0) { f.current_value = Math.round(Number(f.cost) * Number(f.last_valuation) / f.cap * 100) / 100; f.as_of = new Date().toISOString().slice(0, 10) } }
async function save() { msg.value = ''; try { await $fetch('/api/wealth', { method: 'POST', body: { ...f, id: f.id || undefined, entity_id: f.entity_id || null, as_of: f.as_of || null, book_from: f.book_from || null } }); open.value = false; await refresh() } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.' } }
const moic = (r: R) => (Number(r.cost) > 0 ? ((Number(r.current_value ?? 0) + Number(r.realized ?? 0)) / Number(r.cost)).toFixed(2) + 'x' : '—')
// A holding valued from a company's books: how the figure was reached.
interface Basis { period_end: string; source: string; currency: string; equity: number; less_subsidiaries: number; pct: number; pct_how?: string }
const SRC: Record<string, string> = { api: 'QuickBooks', upload: 'statement upload', sheet: 'linked sheet', manual: 'entered figures', bank: 'bank' }
const bookLine = (r: R) => { const b = r.meta?.book_basis as Basis | undefined; if (!r.meta?.book_entity && !r.meta?.book_company) return ''; if (!b) return 'Book value · no balance sheet yet' + (r.meta?.book_company && r.ownership_pct === null ? ' or no stake from the Aidi Angel Fund\'s investment' : '')
  // Month names written out here: the server and the browser abbreviate them differently (Sept, Sep).
  const d = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(b.period_end.slice(5, 7)) - 1] + ' ' + b.period_end.slice(0, 4)
  return 'Book value · equity ' + usd(b.equity, b.currency) + (b.less_subsidiaries ? ' less ' + usd(b.less_subsidiaries, b.currency) + ' group stakes' : '') + (b.pct !== 100 ? ' × ' + b.pct + '%' : '') + ' · ' + d + ' ' + (SRC[b.source] ?? b.source) + (b.pct_how?.startsWith('from') ? ' · ' + b.pct + '% ' + b.pct_how : '') }
// Roll up: positions in the same account (a brokerage account, or one platform for one owner) as one line with their
// total, opened to see each position. On by default; the choice is remembered in this browser.
const byAcct = ref(true)
onMounted(() => { try { byAcct.value = localStorage.getItem('aum_rollup') !== '0' } catch { /* private mode */ } })
watch(byAcct, (v) => { try { localStorage.setItem('aum_rollup', v ? '1' : '0') } catch { /* private mode */ } })
const opened = ref<string[]>([])
const toggle = (k: string) => { opened.value = opened.value.includes(k) ? opened.value.filter((x) => x !== k) : [...opened.value, k] }
type Item = { k: 'r'; r: R } | { k: 'a'; id: string; label: string; owner: string; rows: R[]; cost: number | null; value: number; cur: string; asOf: string | null }
const ownerOf = (r: R) => r.client_name ?? r.entity ?? '—'
function itemsOf(rows: R[]): Item[] {
  if (!byAcct.value) return rows.map((r) => ({ k: 'r' as const, r }))
  // Lines no longer held (sold, or from a disconnected connection) never roll up with the ones still held.
  const keyOf = (r: R) => (r.platform && r.category !== 'liability' ? r.platform + '|' + String(r.meta?.account ?? '') + '|' + (r.wm_client_id ?? r.entity_id ?? r.client_name ?? '') + (r.status === 'active' ? '' : '|' + r.status) : '')
  const m = new Map<string, R[]>(); const order: string[] = []
  rows.forEach((r, i) => { const k = keyOf(r) || '#' + i; if (!m.has(k)) { m.set(k, []); order.push(k) } m.get(k)!.push(r) })
  return order.map((k) => {
    const rs = m.get(k)!
    if (rs.length === 1) return { k: 'r' as const, r: rs[0]! }
    const curs = [...new Set(rs.map((x) => x.currency))], costs = rs.filter((x) => x.cost !== null && x.cost !== '')
    return { k: 'a' as const, id: k, label: [rs[0]!.platform, rs[0]!.meta?.account as string | undefined].filter(Boolean).join(' · ') + (rs[0]!.status === 'active' ? '' : ' · ' + (ST[rs[0]!.status] ?? rs[0]!.status).toLowerCase()), owner: ownerOf(rs[0]!), rows: rs,
      cost: costs.length ? costs.reduce((t, x) => t + Number(x.cost), 0) : null, value: rs.reduce((t, x) => t + Number(x.current_value ?? 0), 0), cur: curs.length === 1 ? curs[0]! : 'USD',
      asOf: rs.map((x) => x.as_of).filter(Boolean).sort().pop() ?? null }
  })
}
const dateOf = (d: string | null) => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }) : '—')
const ST: Record<string, string> = { active: 'Active', realized: 'Realized', at_cost: 'At cost', nil: 'Held at nil', written_off: 'Written off', sold: 'Sold' }
</script>
<template>
  <section v-if="data">
    <p class="label">Family Office</p>
    <div class="head"><div><h1>Investments &amp; AUM</h1><p class="lead">One list of every holding. The family's own account at Aidi Wealth (The Gbolade Family) shows under Main Fund and counts in family net worth; other clients' assets show under client assets. A holding added here or on a wealth client's Holdings tab is the same line, so add it once.</p></div><button v-if="canEdit" class="btn" @click="edit()">Add holding</button></div>
    <div class="kp">
      <div class="k hero"><em>Family net worth (conservative)</em><b>{{ brief(usd(data.totals.nav)) }}</b><i>Management basis {{ usd(data.totals.mgmtNav) }}</i></div>
      <div class="k"><em>Total assets</em><b>{{ brief(usd(data.totals.assets)) }}</b><i>less {{ usd(data.totals.liabilities) }} liabilities</i></div>
      <div class="k"><em>Aidi Wealth AUM</em><b>{{ brief(usd(data.totals.wealthAum)) }}</b><i>{{ usd(data.totals.clientAssets) }} client assets advised</i></div>
      <div class="k"><em>Venture positions</em><b>{{ brief(usd(data.totals.ventureValue + data.totals.ventureRealized)) }}</b><i>{{ usd(data.totals.ventureCost) }} invested · {{ data.totals.ventureCost ? ((data.totals.ventureValue + data.totals.ventureRealized) / data.totals.ventureCost).toFixed(2) + 'x' : '—' }}</i></div>
      <button class="k fl" :class="{ on: onlyFlags }" @click="onlyFlags = !onlyFlags"><em>Need attention</em><b :class="{ r: data.totals.flags }">{{ data.totals.flags }}</b><i>{{ onlyFlags ? 'Showing flagged only' : 'Show flagged only' }}</i></button>
    </div>
    <div class="top2"><div class="card"><DonutChart title="Family assets by type" total-label="Assets" currency="USD" :segments="mix" /></div>
      <div class="card secs"><button v-for="[k, l, d] in SEC" :key="k" type="button" class="sb" :class="{ on: tab === k }" @click="tab = k"><b>{{ l }}</b><span>{{ d }}</span></button></div></div>
    <BrokerageLinks v-if="canEdit" :entities="entities ?? []" :clients="wmClients ?? []" @changed="refresh()" />
    <ApmexUpload v-if="canEdit" :entities="entities ?? []" :clients="wmClients ?? []" @changed="refresh()" />
    <div v-if="groups.length || soldN" class="rlw"><label><input v-model="byAcct" type="checkbox"> Group positions by account</label><label v-if="soldN"><input v-model="showSold" type="checkbox"> Show sold ({{ soldN }})</label></div>
    <div v-for="[cat, rows] in groups" :key="cat" class="grp">
      <p class="gh">{{ CAT[cat] ?? cat }} <span>{{ usd(rows.reduce((a, r) => a + Number(r.current_value ?? 0), 0)) }}</span></p>
      <div class="box"><table><thead><tr><th>Holding</th><th>{{ tab === 'client' ? 'Client' : 'Held by' }}</th><th class="n">{{ tab === 'venture' ? 'Invested' : 'Cost' }}</th><th class="n">Value</th><th v-if="tab === 'venture'" class="n">Multiple</th><th>As of</th><th /></tr></thead>
        <tbody><template v-for="it in itemsOf(rows)" :key="it.k === 'r' ? it.r.id : it.id"><tr v-if="it.k === 'a'" class="ac" :class="{ op: opened.includes(it.id) }" @click="toggle(it.id)"><td><b class="nm"><span class="car">{{ opened.includes(it.id) ? '▾' : '▸' }}</span>{{ it.label }}</b><span class="sub">{{ it.rows.length }} positions · click to {{ opened.includes(it.id) ? 'close' : 'see each' }}</span></td><td class="mut">{{ it.owner }}</td><td class="n mut">{{ it.cost === null ? '—' : usd(it.cost, it.cur) }}</td><td class="n"><b>{{ usd(it.value, it.cur) }}</b></td><td v-if="tab === 'venture'" class="n" /><td class="mut">{{ dateOf(it.asOf) }}</td><td /></tr><template v-for="r in (it.k === 'r' ? [it.r] : opened.includes(it.id) ? it.rows : [])" :key="r.id"><tr :class="{ ch: it.k === 'a' }"><td><b class="nm">{{ r.name }}</b><span v-if="bookLine(r)" class="sub bk">{{ bookLine(r) }}</span><span class="sub">{{ [r.platform, r.status !== 'active' ? ST[r.status] : '', r.ownership_pct ? Number(r.ownership_pct) + '%' : '', plain(r.notes)].filter(Boolean).join(' · ') }}</span><span v-for="(fl, i) in flagText(r.notes)" :key="i" class="flag">{{ fl }}</span></td>
          <td class="mut">{{ r.client_name ?? r.entity ?? '—' }}<NuxtLink v-if="r.wm_client_id && r.wm_client !== ownerOf(r)" :to="'/wealth-mgmt/clients/' + r.wm_client_id" class="owner">{{ r.wm_client }}</NuxtLink></td><td class="n mut">{{ usd(r.cost, r.currency) }}</td><td class="n"><b :class="{ neg: r.category === 'liability' }">{{ r.category === 'liability' ? '−' : '' }}{{ usd(r.current_value, r.currency) }}</b><span v-if="r.realized && Number(r.realized)" class="sub">+ {{ usd(r.realized, r.currency) }} realized</span><span v-if="r.meta?.mgmt_value" class="sub">mgmt {{ usd(r.meta.mgmt_value as number) }}</span><span v-if="r.meta?.last_valuation" class="sub">at {{ usd(r.meta.last_valuation as number) }} valuation</span></td>
          <td v-if="tab === 'venture'" class="n">{{ moic(r) }}</td><td class="mut">{{ r.as_of ? new Date(r.as_of + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }) : '—' }}</td>
          <td class="n"><button v-if="canEdit" class="link" @click="edit(r)">Edit</button></td></tr></template></template></tbody></table></div>
    </div>
    <EmptyState v-if="!groups.length" card icon="portfolio" :title="onlyFlags ? 'Nothing flagged here' : 'No holdings yet'" text="Add a holding with its value and date. Update the value whenever a statement arrives."><button v-if="canEdit && !onlyFlags" class="btn" @click="edit()">Add holding</button></EmptyState>
    <AppModal :open="open" :title="f.id ? 'Edit holding' : 'Add a holding'" wide @close="open = false">
      <form id="hf" class="frm" @submit.prevent="save">
        <label class="label w">Name<input v-model="f.name" required maxlength="200"></label>
        <label class="label">Section<select v-model="f.section"><option v-for="[k, l] in SEC" :key="k" :value="k">{{ l }}</option></select></label>
        <label class="label">Type<select v-model="f.category"><option v-for="(l, k) in CAT" :key="k" :value="k">{{ l }}</option></select></label>
        <label v-if="f.section === 'client'" class="label">Client<input v-model="f.client_name" maxlength="200"></label>
        <label v-else class="label">Held by<select v-model="f.entity_id"><option value="">—</option><option v-for="e in entities ?? []" :key="e.id" :value="e.id">{{ e.name }}</option></select></label>
        <label class="label">Owner (wealth client)<select v-model="f.wm_client_id"><option :value="null">— Not a wealth client asset —</option><option v-for="c in wmClients" :key="c.id" :value="c.id">{{ c.name }} ({{ c.country }})</option></select></label>
        <label class="label">Platform or custodian<input v-model="f.platform" maxlength="120"></label>
        <label class="label">Currency<select v-model="f.currency"><option v-for="c in ['USD', 'NGN', 'GBP', 'EUR']" :key="c">{{ c }}</option></select></label>
        <label class="label">Cost / invested<input v-model="f.cost" inputmode="decimal"></label>
        <label class="label">Value from<select v-model="f.book_from"><option value="">Entered by hand</option><optgroup label="Aidi companies"><option v-for="e in entities ?? []" :key="e.id" :value="'entity:' + e.id">Books of {{ e.name }}</option></optgroup><optgroup v-if="data.companies.length" label="Portfolio companies"><option v-for="c in data.companies" :key="c.id" :value="'company:' + c.id">Books of {{ c.name }}</option></optgroup></select></label>
        <label class="label">Current value<input v-model="f.current_value" inputmode="decimal" :disabled="!!f.book_from" :placeholder="f.book_from ? 'From the latest balance sheet' : ''"></label>
        <label class="label">Realized proceeds<input v-model="f.realized" inputmode="decimal"></label>
        <label class="label">Ownership %<input v-model="f.ownership_pct" inputmode="decimal" :placeholder="f.book_from.startsWith('company:') ? 'Blank: from the fund\'s investment' : ''"></label>
        <template v-if="f.section === 'venture'"><label class="label">Last known valuation<input v-model="f.last_valuation" inputmode="decimal" placeholder="e.g. 15000000"></label>
          <div class="label mtv"><span>{{ f.cap ? 'SAFE cap ' + usd(f.cap) : 'No cap on file' }}</span><button type="button" class="btn secondary" :disabled="!f.cap || !Number(f.last_valuation) || !Number(f.cost)" @click="markToValuation">Mark to valuation</button></div></template>
        <label class="label">Status<select v-model="f.status"><option v-for="(l, k) in ST" :key="k" :value="k">{{ l }}</option></select></label>
        <label class="label">Value as of<input v-model="f.as_of" type="date"></label>
        <label class="cb"><input v-model="f.in_nav" type="checkbox"> Count in family net worth</label><label class="cb"><input v-model="f.in_aum" type="checkbox"> Count in reported AUM</label>
        <label class="label w">Notes (start a line with FLAG: to mark something to resolve)<textarea v-model="f.notes" rows="3" maxlength="3000" /></label>
        <p v-if="msg" class="error w">{{ msg }}</p>
      </form>
      <template #foot><DeleteButton v-if="f.id" type="holding" :id="f.id" :name="f.name" @deleted="open = false; refresh()" /><button class="btn secondary" type="button" @click="open = false">Cancel</button><button class="btn" type="submit" form="hf">Save</button></template>
    </AppModal>
  </section>
</template>
<style scoped>
.head { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; } .head h1 { margin: 0; } .lead { color: var(--c-muted); margin: 4px 0 0; max-width: 720px; }
.kp { display: grid; grid-template-columns: 1.4fr repeat(4, 1fr); gap: 12px; margin: 18px 0; } .k { background: #fff; border: 1px solid var(--c-rule); padding: 14px 16px; display: flex; flex-direction: column; gap: 3px; text-align: left; font: inherit; } .k em { font-style: normal; font-size: 12.5px; color: var(--c-muted); } .k b { font-size: 24px; font-weight: 600; letter-spacing: -.02em; } .k i { font-style: normal; font-size: 12px; color: var(--c-muted); }
.k.hero { background: linear-gradient(135deg, #0c1a2e, #1c3d63); border: 0; } .k.hero em, .k.hero i { color: rgba(255,255,255,.7); } .k.hero b { color: #fff; font-size: 28px; } .k.fl { cursor: pointer; } .k.fl.on { border-color: var(--c-navy); box-shadow: inset 0 0 0 1px var(--c-navy); } .r { color: var(--c-danger); }
.top2 { display: grid; grid-template-columns: 1fr 1.3fr; gap: 12px; margin-bottom: 8px; } .secs { display: flex; flex-direction: column; gap: 6px; } .sb { text-align: left; background: #fff; border: 1px solid var(--c-rule); padding: 10px 12px; font: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 2px; } .sb span { font-size: 12.5px; color: var(--c-muted); } .sb.on { border-color: var(--c-navy); background: #f6f8fb; box-shadow: inset 3px 0 0 var(--c-navy); }
.gh { font-size: 12px; font-weight: 600; color: var(--c-muted); text-transform: uppercase; letter-spacing: .07em; margin: 18px 0 8px; display: flex; justify-content: space-between; } .gh span { color: var(--c-ink); letter-spacing: 0; }
.box { background: #fff; border: 1px solid var(--c-rule); overflow-x: auto; } table { width: 100%; border-collapse: collapse; } th { text-align: left; font-weight: 400; font-size: 12.5px; color: var(--c-muted); padding: 9px 14px; border-bottom: 1px solid var(--c-rule); background: #fbfaf7; } td { padding: 11px 14px; border-bottom: 1px solid var(--c-rule); font-size: 13.5px; vertical-align: top; } tr:last-child td { border-bottom: 0; }
.nm { font-weight: 600; } .sub { display: block; font-size: 12px; color: var(--c-muted); margin-top: 2px; }  .sub.bk { color: var(--c-blue-deep); } .flag { display: inline-block; font-size: 11.5px; background: rgba(181,71,8,.09); color: var(--c-warn); padding: 2px 8px; margin: 4px 4px 0 0; } .n { text-align: right; white-space: nowrap; } .mut { color: var(--c-muted); } .neg { color: var(--c-danger); } .link { background: none; border: 0; color: var(--c-blue-deep); cursor: pointer; font: inherit; }
.frm { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; } .frm input:not([type="checkbox"]), .frm select, .frm textarea { width: 100%; min-width: 0; box-sizing: border-box; } .frm .w { grid-column: 1 / -1; } label.label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; } input, select, textarea { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); background: #fff; } .cb { display: flex; gap: 8px; align-items: center; font-size: 13.5px; } .cb input { width: auto; } .error { color: var(--c-danger); }
@media (max-width: 1100px) { .kp { grid-template-columns: 1fr 1fr; } .top2 { grid-template-columns: 1fr; } .frm { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.mtv { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--c-muted); justify-content: flex-end; }
.ac { cursor: pointer; background: #fafbfc; } .ac:hover { background: var(--c-paper-2); } .car { display: inline-block; width: 16px; color: var(--c-muted); font-size: 11px; } tr.ch td:first-child { padding-left: 34px; }
.rlw { display: flex; flex-wrap: wrap; gap: 18px; font-size: 13px; color: var(--c-ink-soft); } .rlw label { display: inline-flex; align-items: center; gap: 6px; }
.owner { display: block; width: fit-content; margin-top: 3px; font-size: 11.5px; padding: 1px 7px; background: var(--c-signal-soft); color: var(--c-blue-deep); text-decoration: none; }
</style>
