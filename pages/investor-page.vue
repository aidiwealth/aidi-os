<script setup lang="ts">
const brand = useBrand()
import type PageInvitesT from '~/components/PageInvites.vue'
const { canPath } = useModuleAccess()
// Your public investor page: what investors see at finvry.com/c/your-company. Metrics come from Financials.
useHead({ title: 'Investor page' })
interface Pg { email_gate?: boolean; invite_only?: string[]; forecast_id?: string | null; forecast_group?: boolean; captable_id?: string | null; captable_detail?: 'summary' | 'holders'; deck_id?: string | null; board_id?: string | null; logo_id?: string | null; cover_id?: string | null; show_logo?: boolean; show_cover?: boolean; slug: string; published: boolean; headline: string | null; about: string | null; website: string | null; deck_url: string | null; contact_email: string | null; metrics: string[]; period_type: string; views: number; last_viewed_at: string | null }
// The lists for the pickers load alongside, without holding the page up (the settings above are all it needs to show).
const [__p2031_0, __p2031_1, __p2031_2, __p2031_3, __p2031_4] = [
  useLazyFetch<{ decks: { id: string; title: string; primary_deck: boolean; stats: { total: number } }[] }>('/api/documents/decks', { key: 'page-decks' }),
  useLazyFetch<{ boards: { id: string; name: string; audience: string }[] }>('/api/financials/boards', { key: 'page-boards', immediate: canPath('/financials/boards'), default: () => ({ boards: [] }) }),
  useLazyFetch<{ forecasts: { id: string; name: string }[] }>('/api/forecast', { key: 'page-fcs', immediate: canPath('/forecast'), default: () => ({ forecasts: [] }) }),
  useLazyFetch<{ captables: { id: string; name: string }[] }>('/api/equity', { query: { list: 1 }, key: 'page-cts', immediate: canPath('/cap-table'), default: () => ({ captables: [] }) }),
  useLazyFetch<{ url: string | null; title: string | null }>('/api/documents/decks/primary', { key: 'main-deck' })]
const { data, refresh } = await useFetch<{ room?: { available: boolean; files?: number; on?: boolean; views?: number; rooms?: { id: string; name: string; files: number }[]; room_id?: string | null }; cash_sec?: { has: boolean; on: boolean }; group_forecast?: boolean; invites?: InstanceType<typeof PageInvitesT>['$props']['invites']; visitors?: { total: number; recent: { email: string; name: string | null; created_at: string; last_viewed_at: string; views: number }[] }; page: Pg; exists: boolean; base: string; metrics: { key: string; label: string; group?: string }[]; company: string }>('/api/investor-page')
const f = reactive({ show_logo: true, show_cover: true, email_gate: false, cash_with_securities: undefined as boolean | undefined, forecast_id: null as string | null, captable_id: null as string | null, captable_detail: 'summary' as 'summary' | 'holders', deck_id: null as string | null, board_id: null as string | null, logo_id: null as string | null, cover_id: null as string | null, slug: '', published: false, headline: '', about: '', website: '', deck_url: '', contact_email: '', metrics: [] as string[], period_type: 'month', show_sectors: false })
watchEffect(() => { if (data.value?.cash_sec?.has) f.cash_with_securities = data.value.cash_sec.on })
watchEffect(() => { const p = data.value?.page; if (p) Object.assign(f, { show_logo: p.show_logo !== false, show_cover: p.show_cover !== false, email_gate: !!p.email_gate, forecast_id: p.forecast_group ? 'group' : p.forecast_id ?? null, captable_id: p.captable_id ?? null, captable_detail: p.captable_detail ?? 'summary', deck_id: p.deck_id ?? null, board_id: p.board_id ?? null, logo_id: p.logo_id ?? null, cover_id: p.cover_id ?? null, slug: p.slug, published: p.published, headline: p.headline ?? '', about: p.about ?? '', website: p.website ?? '', deck_url: p.deck_url ?? '', contact_email: p.contact_email ?? '', metrics: p.metrics.filter((k) => !data.value?.metrics?.length || data.value.metrics.some((m) => m.key === k)), period_type: p.period_type, show_sectors: !!(p as { show_sectors?: boolean }).show_sectors }) })
const msg = ref(''); const ok = ref(''); const busy = ref(false)
const { data: deckList } = __p2031_0
const { data: boards } = __p2031_1
const { data: fcs } = __p2031_2
const { data: cts } = __p2031_3
const { data: mainDeck } = __p2031_4
async function upImg(kind: 'cover_id', ev: Event) { const file = (ev.target as HTMLInputElement).files?.[0]; if (!file) return; const fd = new FormData(); fd.append('file', file); try { f[kind] = (await $fetch<{ id: string }>('/api/investor-page/media', { method: 'POST', body: fd })).id; await save() } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not upload.' } }
async function save(publish?: boolean) {
  busy.value = true; msg.value = ''; ok.value = ''
  if (publish !== undefined) f.published = publish
  try { const r = await $fetch<{ url: string }>('/api/investor-page', { method: 'POST', body: { ...f, logo_id: undefined } }); ok.value = f.published ? 'Live at ' + r.url : 'Saved (not published).'; await refresh() }
  catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.' } finally { busy.value = false }
}
async function setRoom(on: boolean, rid?: string) { busy.value = true; msg.value = ''; try { await $fetch('/api/investor-page', { method: 'POST', body: { ...f, room: on, room_id: rid ?? data.value?.room?.room_id ?? undefined } }); await refresh(); ok.value = rid ? 'The button now opens ' + (data.value?.room?.rooms?.find((x) => x.id === rid)?.name ?? 'that room') + '.' : on ? 'Data room button added.' : 'Data room button removed.' } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not save.' } finally { busy.value = false } }
</script>

<template>
  <section v-if="data">
    <p class="label">Investor relations</p>
    <InvestorTabs />
    <div class="hd"><h1>Investor page</h1><div class="row"><a v-if="data.page.published" :href="data.base + data.page.slug" target="_blank" rel="noopener" class="btn secondary">View live page</a>
      <button class="btn" type="button" :disabled="busy" @click="save(!f.published)">{{ f.published ? 'Unpublish' : 'Publish' }}</button></div></div>
    <p class="lead">A public page for {{ data.company }}, updated from Financials. {{ data.page.published ? data.page.views + ' views so far.' : '' }}</p>
    <p v-if="ok" class="ok">{{ ok }}</p><p v-if="msg" class="error">{{ msg }}</p>
    <form class="grid" @submit.prevent="save()">
      <div class="card frm">
        <div class="imgs"><div class="label"><span class="lt">Logo<label class="sw"><input v-model="f.show_logo" type="checkbox" @change="save()"> Show on page</label></span><CompanyLogo :company="data.company" :edit="brand.key === 'aidi'" note="Your logo is set once in Settings." /></div>
          <div class="label"><span class="lt">Cover image<label class="sw"><input v-model="f.show_cover" type="checkbox" @change="save()"> Show on page</label></span><div class="cv" :class="{ dim: !f.show_cover }"><img v-if="f.cover_id" :src="'/api/public/media/' + f.cover_id" alt=""><DropZone compact accept=".png,.jpg,.jpeg,.webp" :label="f.cover_id ? 'Replace cover image' : 'Upload a cover image'" hint="Wide image, e.g. 1600 × 600" @change="upImg('cover_id', $event)" /><button v-if="f.cover_id" type="button" class="lk" @click="f.cover_id = null; save()">Remove</button></div></div></div>
        <label class="label">Page address<span class="addr"><span>{{ data.base }}</span><input v-model="f.slug" required maxlength="41"></span></label>
        <div class="label"><span class="lh">Headline<AiWrite v-model="f.headline" purpose="investor_page" field="headline" :context="{ about: f.about, website: f.website }" /></span><input v-model="f.headline" maxlength="200" placeholder="e.g. AI voice infrastructure for Africa"></div>
        <div class="label"><span class="lh">About the company<AiWrite v-model="f.about" purpose="investor_page" field="about" :context="{ headline: f.headline, website: f.website }" /></span><ClientOnly><RichEditor v-model="f.about" :min-height="280" :max-length="60000" placeholder="What you do, who you serve, traction, team." /></ClientOnly></div>
        <div class="two"><label class="label">Website<input v-model="f.website" maxlength="300" placeholder="https://"></label><label class="label">Deck<select v-model="f.deck_id"><option :value="null">{{ deckList?.decks.length ? 'Main deck (★ in Decks)' : 'No deck yet' }}</option><option v-for="d in deckList?.decks ?? []" :key="d.id" :value="d.id">{{ d.title }}{{ d.primary_deck ? ' ★' : '' }} · {{ d.stats.total }} views</option></select>
          <span class="muted">Shown with viewer analytics. <NuxtLink v-if="canPath('/decks')" to="/decks">Upload or manage decks</NuxtLink>{{ deckList?.decks.length ? '' : ' (none yet)' }}.</span></label>
        <label v-if="!deckList?.decks.length" class="label">Or a deck link<input v-model="f.deck_url" maxlength="500" placeholder="https://"></label></div>
        <label class="label">Contact email for investors<input v-model="f.contact_email" type="email" maxlength="254"></label>
        <div class="room"><label class="chk"><input v-model="f.email_gate" type="checkbox"> Ask visitors for their email before showing the page</label>
          <span class="muted">Visitors see your name and headline with the rest of the page behind a light veil, and open it with their email. They are asked once per device; your team never is. Save to apply.</span>
          <details v-if="data.visitors?.total" class="vis"><summary>{{ data.visitors.total }} {{ data.visitors.total === 1 ? 'person has' : 'people have' }} given their email</summary>
            <div class="vl"><div v-for="v in data.visitors.recent" :key="v.email" class="vr"><span><b>{{ v.name || v.email }}</b><em v-if="v.name">{{ v.email }}</em></span><span class="muted">{{ v.views }} {{ v.views === 1 ? 'visit' : 'visits' }} · last {{ new Date(v.last_viewed_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) }}</span></div></div></details></div>
        <div v-if="data.room?.available" class="room"><label class="chk"><input type="checkbox" :checked="data.room.on" :disabled="busy" @change="setRoom(($event.target as HTMLInputElement).checked)"> Show an “Open data room” button</label>
          <label v-if="(data.room.rooms?.length ?? 0) > 1" class="label">Opens<select :value="data.room.room_id ?? ''" :disabled="busy" @change="setRoom(true, ($event.target as HTMLSelectElement).value)"><option v-for="r in data.room.rooms" :key="r.id" :value="r.id">{{ r.name }} ({{ r.files }} {{ r.files === 1 ? 'file' : 'files' }})</option></select></label>
          <span class="muted">{{ data.room.files ? data.room.files + ' file' + (data.room.files === 1 ? '' : 's') + ' in this data room; visitors see only this room.' : 'This data room is empty.' }} {{ (data.page.invite_only ?? []).includes('room') ? 'Only people you invite can open it.' : 'Anyone with the link can see it once they give an email; make it invite-only below.' }} Your NDA applies.{{ data.room.on ? ' ' + data.room.views + ' views so far.' : '' }} <NuxtLink to="/fundraising">Manage the data room</NuxtLink></span></div>
      </div>
      <div class="card frm">
        <b>Numbers to show</b>
        <label v-if="canPath('/financials/boards')" class="label">Source<select v-model="f.board_id"><option :value="null">Choose metrics here</option><option v-for="b in boards?.boards ?? []" :key="b.id" :value="b.id">{{ b.name }} board (same figures and charts)</option></select></label>
        <p v-if="f.board_id && canPath('/financials/boards')" class="muted">The page shows this board exactly as in <NuxtLink v-if="canPath('/financials/boards')" to="/financials/boards">Boards</NuxtLink><template v-else>Boards</template>.</p>
        <template v-else><p class="muted">Pick up to 8.</p>
        <template v-for="(m, mi) in data.metrics" :key="m.key"><b v-if="m.group && m.group !== data.metrics[mi - 1]?.group" class="mgh">{{ m.group }}</b><label class="chk"><input v-model="f.metrics" type="checkbox" :value="m.key" :disabled="!f.metrics.includes(m.key) && f.metrics.length >= 8"> {{ m.label }}</label></template>
        <label v-if="data.metrics.some((m) => m.group === 'Customers and retention')" class="chk"><input v-model="f.show_sectors" type="checkbox"> Revenue by customer sector (no names)</label>
        <label v-if="data.cash_sec?.has" class="chk"><input v-model="f.cash_with_securities" type="checkbox"> Count treasury bills and other marketable securities as cash</label>
        <label class="label">Show figures<select v-model="f.period_type"><option value="month">Monthly</option><option value="quarter">Quarterly</option><option value="year">Yearly</option></select></label>
        <p v-if="f.period_type !== 'month'" class="muted">If you keep monthly figures only, they are added up into {{ f.period_type === 'year' ? 'years' : 'quarters' }}; the {{ f.period_type === 'year' ? 'year' : 'quarter' }} still under way shows once it ends.</p></template>
        <template v-if="canPath('/forecast') || canPath('/cap-table')"><b class="sb">Forecast and ownership</b>
          <label v-if="canPath('/forecast')" class="label">Forecast<select v-model="f.forecast_id"><option :value="null">Don't show a forecast</option><option v-if="data.group_forecast" value="group">Group forecast (all companies added together)</option><option v-for="x in fcs?.forecasts ?? []" :key="x.id" :value="x.id">{{ x.name }}</option></select></label>
          <template v-if="canPath('/cap-table')"><label class="label">Cap table<select v-model="f.captable_id"><option :value="null">Don't show ownership</option><option v-for="x in cts?.captables ?? []" :key="x.id" :value="x.id">{{ x.name }}</option></select></label>
            <label v-if="f.captable_id" class="label">Show<select v-model="f.captable_detail"><option value="summary">Ownership by group only</option><option value="holders">Every holder, with shares and SAFEs</option></select></label>
            <p v-if="f.captable_id && (data.page.invite_only ?? []).includes('captable')" class="muted">Only people you invite see it.</p><p v-else-if="f.captable_id" class="muted">The page is public{{ f.captable_detail === 'holders' ? ': anyone can see each holder by name.' : '. Names are not shown.' }} You can keep it for invited investors below.</p></template></template>
        <button class="btn" type="submit" :disabled="busy">Save</button>
      </div>
    </form>
    <PageInvites v-if="data.exists" :invite-only="data.page.invite_only ?? []" :invites="data.invites ?? []" :room="!!data.room?.on" :captable="!!data.page.captable_id" :published="data.page.published" @changed="refresh()" />
  </section>
</template>

<style scoped>
.hd { display: flex; justify-content: space-between; align-items: end; gap: 12px; flex-wrap: wrap; } .row { display: flex; gap: 8px; } .row a { text-decoration: none; } .lead { color: var(--c-ink-soft); max-width: 780px; }
.grid { display: grid; grid-template-columns: 1.5fr 1fr; gap: 14px; align-items: start; } .frm { display: flex; flex-direction: column; gap: 12px; } label.label { display: flex; flex-direction: column; gap: 6px; }
input, textarea, select { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); background: #fff; } .two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.addr { display: flex; align-items: center; border: 1px solid var(--c-rule-strong); } .addr span { padding: 0 8px; font-size: 13px; color: var(--c-muted); background: var(--c-paper-2); align-self: stretch; display: flex; align-items: center; } .addr input { border: 0; flex: 1; }
.chk { display: flex; gap: 8px; align-items: center; font-size: 14px; } .chk input { width: auto; } .muted { color: var(--c-muted); font-size: 13px; margin: 0; } .ok { color: var(--c-ok); } .error { color: var(--c-danger); }
@media (max-width: 900px) { .grid, .two { grid-template-columns: 1fr; } }
.lt { display: flex; justify-content: space-between; align-items: center; gap: 8px; } .sw { display: inline-flex; gap: 6px; align-items: center; font-weight: 400; font-size: 13px; color: var(--c-muted); cursor: pointer; } .cv.dim img { opacity: .4; }
.imgs { display: grid; grid-template-columns: 1fr 1.6fr; gap: 14px; } .lg { display: flex; gap: 12px; align-items: center; } .lg img, .ph { width: 64px; height: 64px; object-fit: contain; border: 1px solid var(--c-rule); background: #fff; flex: none; } .ph { display: grid; place-items: center; font-size: 26px; font-weight: 600; color: var(--c-muted); } .cv { display: flex; flex-direction: column; gap: 6px; } .cv img { width: 100%; height: 110px; object-fit: cover; } .lk { background: none; border: 0; color: var(--c-danger); cursor: pointer; font: inherit; font-size: 12.5px; align-self: flex-start; } @media (max-width: 900px) { .imgs { grid-template-columns: 1fr; } }
.room { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; background: var(--c-signal-soft); }
.sb { margin-top: 8px; padding-top: 12px; border-top: 1px solid var(--c-rule); }
div.label { display: flex; flex-direction: column; gap: 6px; } .lh { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.mgh { display: block; font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--c-muted); margin: 10px 0 2px; }
.vis { margin-top: 4px; font-size: 13.5px; } .vis summary { cursor: pointer; color: var(--c-blue-deep); } .vl { display: flex; flex-direction: column; margin-top: 8px; max-height: 280px; overflow-y: auto; } .vr { display: flex; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--c-rule); } .vr > span:first-child { display: flex; flex-direction: column; min-width: 0; } .vr em { font-style: normal; font-size: 12.5px; color: var(--c-muted); } .vr b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; }
</style>
