<script setup lang="ts">
// Campaign audiences and lists: the ready-made audiences across the group (kept up to date automatically) and the
// campaign's own lists of people. Separate from LP & partner contacts, which stay about LPs.
useHead({ title: 'Campaign lists' })
interface A { key: string; label: string; group: string; n: number }
interface L { id: string; name: string; n: number; subscribed: number }
interface P { id: string; name: string; email: string; subscribed: boolean; marketing_only: boolean; blocked: boolean }
const { data: aud } = await useFetch<{ audiences: A[] }>('/api/campaigns/audiences')
const { data: ls, refresh } = await useFetch<{ lists: L[] }>('/api/campaigns/lists')
const groups = computed(() => { const m = new Map<string, A[]>(); for (const a of aud.value?.audiences ?? []) { if (!m.has(a.group)) m.set(a.group, []); m.get(a.group)!.push(a) } return [...m.entries()] })
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Something went wrong.'
const msg = ref(''); const ok = ref('')
// lists
const nl = reactive({ open: false, name: '', busy: false })
async function createList() { nl.busy = true; msg.value = ''; try { const r = await $fetch<{ id: string }>('/api/campaigns/lists', { method: 'POST', body: { name: nl.name } }); nl.open = false; nl.name = ''; await refresh(); await openList(r.id) } catch (e) { msg.value = err(e) } finally { nl.busy = false } }
const cur = ref<{ list: { id: string; name: string }; people: P[] } | null>(null); const q = ref('')
async function openList(id: string) { ok.value = ''; cur.value = await $fetch<{ list: { id: string; name: string }; people: P[] }>('/api/campaigns/lists/' + id); q.value = '' }
const shown = computed(() => (cur.value?.people ?? []).filter((p) => !q.value || (p.name + ' ' + p.email).toLowerCase().includes(q.value.toLowerCase())))
async function delList() { if (!cur.value || !await askConfirm('Delete the list "' + cur.value.list.name + '"? The people stay in your contacts.')) return; await $fetch('/api/campaigns/lists', { method: 'POST', body: { id: cur.value.list.id, delete: true } }); cur.value = null; await refresh() }
async function rm(p: P) { if (!cur.value) return; await $fetch('/api/campaigns/lists/' + cur.value.list.id, { method: 'POST', body: { remove: p.id } }); await openList(cur.value.list.id); await refresh() }
// add people: paste "Name <email>", "email, name", "name, email" or just emails, one per line; or a CSV file.
const add = reactive({ text: '', busy: false })
function parse(text: string): { email: string; name?: string }[] {
  const out = new Map<string, string | undefined>()
  for (const line of text.split(/\r?\n/)) {
    const em = line.match(/[^\s<>,;"']+@[^\s<>,;"']+\.[^\s<>,;"']+/)
    if (!em) continue
    const email = em[0].toLowerCase(), rest = line.replace(em[0], '').replace(/[<>"]/g, '').split(/[,;\t]/).map((x) => x.trim()).filter((x) => x && !/@/.test(x))
    if (!out.has(email)) out.set(email, rest[0] || undefined)
  }
  return [...out.entries()].map(([email, name]) => ({ email, name }))
}
const parsed = computed(() => parse(add.text))
async function addPeople() { if (!cur.value || !parsed.value.length) return; add.busy = true; msg.value = ''; try { const r = await $fetch<{ added: number }>('/api/campaigns/lists/' + cur.value.list.id, { method: 'POST', body: { people: parsed.value } }); ok.value = r.added + (r.added === 1 ? ' person' : ' people') + ' added.'; add.text = ''; await openList(cur.value.list.id); await refresh() } catch (e) { msg.value = err(e) } finally { add.busy = false } }
async function fromFile(ev: Event) { const f = (ev.target as HTMLInputElement).files?.[0]; if (f) add.text = (add.text ? add.text + '\n' : '') + await f.text() }
const status = (p: P) => (p.blocked ? 'Do not email' : !p.subscribed ? 'Unsubscribed' : 'Subscribed')
</script>
<template>
  <section>
    <p class="label"><NuxtLink to="/campaigns">Campaigns</NuxtLink></p>
    <div class="hd"><div><h1>Lists &amp; audiences</h1><p class="lead">Who campaigns can go to. Separate from LP &amp; partner contacts; nothing here is added to your LPs.</p></div></div>
    <p v-if="msg" class="error">{{ msg }}</p>

    <h2>Ready-made audiences</h2>
    <p class="mut">Kept up to date from across the group. Pick them in a campaign's Audience step.</p>
    <div class="ag"><div v-for="[g, list] in groups" :key="g" class="agc"><b>{{ g }}</b><span v-for="a in list" :key="a.key" class="ar"><span>{{ a.label }}</span><em>{{ a.n.toLocaleString() }}</em></span></div></div>

    <div class="lh"><h2>Campaign lists</h2><button class="btn" @click="nl.open = true">New list</button></div>
    <p class="mut">Your own lists for campaigns, e.g. event guests or newsletter sign-ups. Add people by pasting or uploading a CSV.</p>
    <div class="lw">
      <div class="box ll"><button v-for="l in ls?.lists ?? []" :key="l.id" class="li" :class="{ on: cur?.list.id === l.id }" @click="openList(l.id)"><span>{{ l.name }}</span><em>{{ l.subscribed }}<template v-if="l.n !== l.subscribed"> / {{ l.n }}</template></em></button>
        <p v-if="!ls?.lists.length" class="mut pad">No campaign lists yet.</p></div>
      <div class="box lp">
        <template v-if="cur"><div class="lt"><h3>{{ cur.list.name }}</h3><span class="mut">{{ cur.people.length }} people</span><button class="lk dn" @click="delList">Delete list</button></div>
          <div class="ad"><DropZone accept=".csv,.txt" no-tip label="Drop a CSV of people here, or click to choose" hint="Any CSV with an email column; a name column is used when there is one" @change="fromFile" />
            <textarea v-model="add.text" rows="4" class="pt" placeholder="Or paste, one per line: Jane Doe <jane@example.com>, or jane@example.com, Jane Doe, or just emails" />
            <div class="ar2"><span class="mut">{{ parsed.length }} {{ parsed.length === 1 ? 'address' : 'addresses' }} found</span><button class="btn" :disabled="!parsed.length || add.busy" @click="addPeople">{{ add.busy ? 'Adding…' : 'Add to list' }}</button></div>
            <p v-if="ok" class="ok">{{ ok }}</p><p class="mut sm">Only add people who expect to hear from you. Unsubscribed and bounced addresses are never emailed.</p></div>
          <input v-model="q" class="sq" placeholder="Search this list" aria-label="Search this list">
          <table><tbody><tr v-for="p in shown.slice(0, 500)" :key="p.id"><td>{{ p.name }}<em>{{ p.email }}</em></td><td class="mut" :class="{ bad: p.blocked || !p.subscribed }">{{ status(p) }}</td><td class="n"><button class="lk" @click="rm(p)">Remove</button></td></tr>
            <tr v-if="!shown.length"><td class="mut">No one here yet.</td></tr></tbody></table>
          <p v-if="shown.length > 500" class="mut">Showing the first 500 of {{ shown.length }}.</p></template>
        <p v-else class="mut pad">Choose a list, or create one.</p>
      </div>
    </div>
    <p class="mut foot">LP &amp; partner contact lists can also be picked in a campaign. They're managed on <NuxtLink to="/contacts">LP &amp; partner contacts</NuxtLink>.</p>

    <AppModal :open="nl.open" title="New campaign list" @close="nl.open = false">
      <label class="label">Name<input v-model="nl.name" maxlength="80" placeholder="e.g. Aidi Haven newsletter" @keydown.enter.prevent="nl.name && createList()"></label>
      <template #foot><button class="btn secondary" @click="nl.open = false">Cancel</button><button class="btn" :disabled="!nl.name || nl.busy" @click="createList">Create</button></template>
    </AppModal>
  </section>
</template>
<style scoped>
.label a { color: inherit; text-decoration: none; } .label a:hover { text-decoration: underline; }
.hd h1 { margin: 0; } .lead { margin: 4px 0 18px; color: var(--c-muted); } h2 { font-size: 19px; margin: 22px 0 4px; } .mut { color: var(--c-muted); font-size: 13.5px; } .sm { font-size: 12.5px; margin: 6px 0 0; } .pad { padding: 16px; margin: 0; }
.ag { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 10px; margin: 10px 0 8px; } .agc { background: #fff; border: 1px solid var(--c-rule); padding: 12px 14px; display: flex; flex-direction: column; gap: 6px; } .agc b { font-size: 13px; letter-spacing: .04em; }
.ar { display: flex; justify-content: space-between; gap: 8px; font-size: 13.5px; } .ar em { font-style: normal; color: var(--c-muted); font-variant-numeric: tabular-nums; }
.lh { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 22px; } .lh h2 { margin: 0; }
.lw { display: grid; grid-template-columns: 260px 1fr; gap: 12px; margin-top: 10px; } @media (max-width: 760px) { .lw { grid-template-columns: 1fr; } }
.box { background: #fff; border: 1px solid var(--c-rule); } .ll { display: flex; flex-direction: column; align-self: start; }
.li { display: flex; justify-content: space-between; gap: 8px; background: none; border: 0; border-bottom: 1px solid var(--c-rule); padding: 11px 14px; font: inherit; text-align: left; cursor: pointer; } .li.on { background: var(--c-paper-2); font-weight: 600; } .li em { font-style: normal; color: var(--c-muted); }
.lp { padding: 14px 16px; min-width: 0; } .lt { display: flex; align-items: baseline; gap: 10px; } .lt h3 { margin: 0; } .dn { margin-left: auto; color: #b3261e; }
.ad { margin: 12px 0; } textarea, input { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); width: 100%; box-sizing: border-box; }
.ar2 { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 8px; } .ar2 .btn:last-child { margin-left: auto; } .pt { margin-top: 8px; }
.sq { margin: 6px 0 8px; } table { width: 100%; border-collapse: collapse; } td { padding: 8px 6px; border-bottom: 1px solid var(--c-rule); font-size: 13.5px; } td em { display: block; font-style: normal; color: var(--c-muted); font-size: 12.5px; } td.bad { color: #b3261e; } .n { text-align: right; }
.lk { background: none; border: 0; padding: 0; color: var(--c-blue-deep); cursor: pointer; font: inherit; font-size: 13px; } .foot { margin-top: 18px; } label.label { display: flex; flex-direction: column; gap: 6px; }
</style>
