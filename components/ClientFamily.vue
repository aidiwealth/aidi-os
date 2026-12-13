<script setup lang="ts">
// Family: a private, view-only page of the client's wealth for people they choose. The link (with copy, status and
// how often it was opened), the people it is shared with, what they can and can't see, and who looked recently.
interface Member { id: string; name: string; relationship: string | null; email: string | null }
interface View { name: string; email: string; viewed_at: string }
const props = defineProps<{ members: Member[]; views: View[]; link: { created_at: string } | null; viewsTotal: number; preview?: boolean }>()
const emit = defineEmits<{ (e: 'changed'): void }>()
const REL = ['Spouse', 'Child', 'Parent', 'Sibling', 'Lawyer / accountant', 'Other']
const f = reactive({ name: '', email: '', relationship: 'Spouse', other: '' })
const adding = ref(false), url = ref(''), copied = ref(false), msg = ref(''), busy = ref('')
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.'
async function call(action: string, extra: Record<string, unknown> = {}) {
  if (props.preview) { msg.value = 'Preview only.'; return null }
  busy.value = action; msg.value = ''
  try { const r = await $fetch<Record<string, any>>('/api/w/family', { method: 'POST', body: { action, ...extra } }); emit('changed'); return r } catch (e) { msg.value = err(e); return null } finally { busy.value = '' }
}
async function makeLink() { const r = await call('link'); if (r?.url) { url.value = r.url; await copy() } }
async function copy() { if (!url.value) return; try { await navigator.clipboard.writeText(url.value); copied.value = true; setTimeout(() => (copied.value = false), 2000) } catch { /* the link stays shown to copy by hand */ } }
async function turnOff() { if (!await askConfirm('Turn off your family link? Anyone with it will no longer be able to open your view.')) return; if (await call('revoke')) url.value = '' }
async function add() {
  if (!f.name.trim()) return
  const rel = f.relationship === 'Other' ? f.other.trim() || 'Other' : f.relationship
  if (await call('add', { name: f.name, email: f.email, relationship: rel })) { Object.assign(f, { name: '', email: '', relationship: 'Spouse', other: '' }); adding.value = false }
}
async function remove(m: Member) { if (await askConfirm('Remove ' + m.name + '?')) await call('remove', { member_id: m.id }) }
const ini = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join('')
const ago = (d: string) => { const s = (Date.now() - new Date(d).getTime()) / 1000; if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; if (s < 86400 * 7) { const n = Math.round(s / 86400); return n === 1 ? 'yesterday' : n + ' days ago' }; return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) }
const when = (d: string) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const lastOf = (m: Member) => (m.email ? props.views.find((v) => v.email?.toLowerCase() === m.email!.toLowerCase())?.viewed_at : props.views.find((v) => v.name?.toLowerCase() === m.name.toLowerCase())?.viewed_at)
const fresh = computed(() => !props.members.length && !props.link && !props.views.length && !adding.value)
</script>
<template>
  <div class="fam">
    <p v-if="msg" class="error">{{ msg }}</p>
    <section v-if="fresh" class="card emp">
      <span class="ic"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3" fill="none" stroke="currentColor" stroke-width="1.8" /><circle cx="17" cy="9" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 20c0-2.5 1.2-4.5 3.5-5" fill="none" stroke="currentColor" stroke-width="1.8" /></svg></span>
      <h3>Share your wealth with the people who matter</h3>
      <p class="mut">Give your spouse, children or lawyer a private, view-only page of your net worth and holdings. They can't change anything, and you can turn it off any time.</p>
      <div class="three"><div><b>View-only</b><span>They see totals and holdings, never documents, ID or bank details.</span></div><div><b>You're told</b><span>We email you each time someone opens it.</span></div><div><b>You're in control</b><span>Turn it off or make a new link in one click.</span></div></div>
      <button type="button" class="btn" :disabled="preview" @click="adding = true">Add your first family member</button>
    </section>
    <div v-else class="g">
      <div class="col">
        <section class="card">
          <div class="hd"><div><h3>Your family view</h3><p class="mut sm">A private, view-only page of your wealth for the people you choose.</p></div><span class="on" :class="{ off: !link }"><i />{{ link ? 'Link on' : 'Link off' }}</span></div>
          <div v-if="link || url" class="lnk"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>
            <code>{{ url || 'Your link is on. For your security we only show it once.' }}</code><button v-if="url" type="button" class="btn secondary sm" @click="copy">{{ copied ? 'Copied' : 'Copy' }}</button></div>
          <div v-if="link" class="meta"><span>Created {{ new Date(link.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) }}</span><span>Opened {{ viewsTotal }} time{{ viewsTotal === 1 ? '' : 's' }}</span><span v-if="views[0]">Last opened by {{ views[0].name.split(' ')[0] }}, {{ ago(views[0].viewed_at) }}</span></div>
          <div class="ac"><button type="button" class="btn sm" :class="{ secondary: !!link }" :disabled="!!busy || preview" @click="makeLink">{{ link ? 'Make a new link' : 'Create family link' }}</button><button v-if="link" type="button" class="lk red" :disabled="!!busy || preview" @click="turnOff">Turn off link</button><span v-if="link" class="mut sm nt">A new link stops the old one working.</span></div>
        </section>
        <section class="card">
          <div class="hd"><div><h3>People you've shared with</h3><p class="mut sm">We email you each time one of them opens your view.</p></div><span class="mut sm">{{ members.length }} {{ members.length === 1 ? 'person' : 'people' }}</span></div>
          <div v-for="m in members" :key="m.id" class="pp"><span class="av">{{ ini(m.name) }}</span><div class="px"><b>{{ m.name }}<em v-if="m.relationship" class="tg">{{ m.relationship }}</em></b><span>{{ m.email || 'No email' }}</span></div>
            <div class="pr"><span>{{ lastOf(m) ? 'Last viewed ' + ago(lastOf(m)!) : 'Not viewed yet' }}</span><button type="button" class="lk red" :disabled="!!busy || preview" @click="remove(m)">Remove</button></div></div>
          <button v-if="!adding" type="button" class="lk addb" :disabled="preview" @click="adding = true">+ Add someone</button>
          <div v-else class="form">
            <input v-model="f.name" placeholder="Full name" aria-label="Full name"><input v-model="f.email" type="email" placeholder="Email (optional)" aria-label="Email">
            <div class="chips"><button v-for="r in REL" :key="r" type="button" :class="{ on: f.relationship === r }" @click="f.relationship = r">{{ r }}</button></div>
            <input v-if="f.relationship === 'Other'" v-model="f.other" placeholder="Relationship" aria-label="Relationship">
            <div class="fb"><button type="button" class="btn sm" :disabled="!f.name.trim() || !!busy" @click="add">Add</button><button type="button" class="lk" @click="adding = false">Cancel</button></div>
          </div>
        </section>
      </div>
      <div class="col">
        <section class="card"><h3>What they can see</h3><ul class="see"><li><i class="y">✓</i>Net worth and totals</li><li><i class="y">✓</i>Mix by type and where it's held</li><li><i class="y">✓</i>Each holding and its value</li><li><i class="n">✕</i>Documents and statements</li><li><i class="n">✕</i>Identity and bank details</li><li><i class="n">✕</i>Making any change</li></ul></section>
        <section class="card"><h3>Recent views</h3><div v-if="views.length" class="tl"><div v-for="(v, i) in views.slice(0, 8)" :key="i" class="ev">{{ v.name }}<span>{{ when(v.viewed_at) }}</span></div></div><p v-else class="mut sm">No one has opened your view yet.</p></section>
      </div>
    </div>
  </div>
</template>
<style scoped>
.fam { display: flex; flex-direction: column; gap: 16px; }
.card h3 { margin: 0; font-size: 15px; } .card p.sm { margin: 4px 0 0; } .sm { font-size: 12.5px; }
.g { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 16px; align-items: start; } .col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.hd { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 4px; }
.on { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #2e7d4f; white-space: nowrap; } .on i { width: 7px; height: 7px; border-radius: 50%; background: #2e7d4f; } .on.off { color: var(--c-muted); } .on.off i { background: #9aa1a9; }
.lnk { display: flex; align-items: center; gap: 10px; border: 1px solid var(--c-rule-strong); padding: 8px 10px 8px 12px; margin: 14px 0 10px; background: #fafaf8; } .lnk svg { width: 16px; height: 16px; color: var(--c-muted); flex: none; }
.lnk code { flex: 1; min-width: 0; font-family: inherit; font-size: 13px; color: var(--c-ink-soft); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.meta { display: flex; gap: 18px; flex-wrap: wrap; font-size: 12.5px; color: var(--c-muted); }
.ac { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-top: 14px; } .nt { margin-left: auto; }
.lk { background: none; border: 0; padding: 0; color: var(--c-blue-deep); font: inherit; font-size: 13px; cursor: pointer; } .lk.red { color: var(--c-danger, #b42318); } .lk:disabled { opacity: .5; cursor: default; }
.pp { display: flex; align-items: center; gap: 12px; padding: 12px 0; border-top: 1px solid var(--c-rule); }
.av { width: 38px; height: 38px; border-radius: 50%; background: #e6eef6; color: var(--c-blue-deep); display: grid; place-items: center; font-weight: 600; font-size: 13px; flex: none; }
.px { flex: 1; min-width: 0; } .px b { display: block; font-size: 14px; } .px span { font-size: 12.5px; color: var(--c-muted); }
.tg { font-style: normal; font-size: 11.5px; font-weight: 500; border: 1px solid var(--c-rule); padding: 1px 7px; margin-left: 8px; color: var(--c-ink-soft); }
.pr { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 12.5px; color: var(--c-muted); text-align: right; }
.addb { display: block; padding: 12px 0 0; border-top: 1px solid var(--c-rule); width: 100%; text-align: left; }
.form { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding-top: 12px; border-top: 1px solid var(--c-rule); }
.form input { border: 1px solid var(--c-rule-strong); padding: 9px 12px; font: inherit; font-size: 13.5px; min-width: 0; }
.chips { grid-column: 1 / -1; display: flex; gap: 6px; flex-wrap: wrap; } .chips button { background: #fff; border: 1px solid var(--c-rule-strong); padding: 6px 10px; font: inherit; font-size: 12.5px; cursor: pointer; }
.chips button.on { background: #eef4fa; border-color: #9dbfdc; color: var(--c-blue-deep); font-weight: 600; }
.fb { grid-column: 1 / -1; display: flex; gap: 12px; align-items: center; }
.see { list-style: none; padding: 0; margin: 10px 0 0; } .see li { display: flex; gap: 8px; align-items: center; font-size: 13px; margin: 7px 0; } .see i { font-style: normal; font-weight: 700; width: 14px; } .y { color: #2e7d4f; } .n { color: #9aa1a9; }
.tl { position: relative; padding-left: 22px; margin-top: 6px; } .tl::before { content: ''; position: absolute; left: 5px; top: 8px; bottom: 8px; width: 1px; background: var(--c-rule-strong); }
.ev { position: relative; padding: 7px 0; font-size: 13px; } .ev::before { content: ''; position: absolute; left: -21px; top: 12px; width: 9px; height: 9px; border-radius: 50%; background: #fff; border: 2px solid var(--c-blue-deep); } .ev span { display: block; font-size: 12px; color: var(--c-muted); }
.emp { text-align: center; padding: 36px 24px; } .emp .ic { width: 56px; height: 56px; border-radius: 50%; background: #eef4fa; color: var(--c-blue-deep); display: grid; place-items: center; margin: 0 auto 12px; } .emp .ic svg { width: 24px; height: 24px; }
.emp h3 { font-size: 18px; } .emp > p { max-width: 520px; margin: 6px auto 0; font-size: 13px; }
.three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin: 22px 0 18px; text-align: left; } .three div { border: 1px solid var(--c-rule); padding: 14px; } .three b { display: block; font-size: 13.5px; } .three span { font-size: 12.5px; color: var(--c-muted); }
@media (max-width: 900px) { .g, .three, .form { grid-template-columns: 1fr; } .nt { margin-left: 0; } }
</style>
