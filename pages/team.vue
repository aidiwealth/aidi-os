<script setup lang="ts">
import type { TeamUser } from '~/server/api/admin/users/index.get'
useHead({ title: 'Team' })
// Fetched together, not one after another (each wait is a round trip to the server).
const [__p95_0, __p95_1, __p95_2] = await Promise.all([
  useFetch<TeamUser[]>('/api/admin/users'),
  useFetch<{ id: string; name: string }[]>('/api/entities'),
  useFetch<{ email: string; roles: string[]; org: { kind: string } | null }>('/api/auth/me')])
const { data: users, error, refresh } = __p95_0
const { data: entities } = __p95_1
const { data: me } = __p95_2
// GPs run this page too on Aidi OS; only an admin gives or changes the Admin role.
const isAdmin = computed(() => (me.value?.roles ?? []).includes('admin'))
const isCo = computed(() => me.value?.org?.kind === 'company')
const AIDI_ROLES = [
  { v: 'admin', label: 'Admin' }, { v: 'gp', label: 'GP' }, { v: 'gp2', label: 'GP2 · Aidi Ventures only' }, { v: 'team', label: 'Team' }, { v: 'family', label: 'Family' },
  { v: 'adviser', label: 'Adviser' }, { v: 'founder', label: 'Founder' }, { v: 'investor', label: 'Investor' }, { v: 'client', label: 'Client' }, { v: 'wealth_client', label: 'Wealth client' }
]
// Admins: the companies GP2 represents (its Financials, governing documents and Trusts & governance records).
const gp2 = reactive({ open: false, all: [] as { id: string; name: string; kind: string }[], sel: [] as string[], busy: false, msg: '' })
async function openGp2() { gp2.open = !gp2.open; if (!gp2.open || gp2.all.length) return; try { const r = await $fetch<{ entities: { id: string; name: string; kind: string }[]; selected: string[] }>('/api/admin/gp2-entities'); gp2.all = r.entities; gp2.sel = r.selected } catch { gp2.msg = 'Could not load.' } }
async function saveGp2() { gp2.busy = true; gp2.msg = ''; try { gp2.sel = (await $fetch<{ selected: string[] }>('/api/admin/gp2-entities', { method: 'POST', body: { ids: gp2.sel } })).selected; gp2.msg = 'Saved.' } catch { gp2.msg = 'Could not save.' } finally { gp2.busy = false } }
// Admins (Aidi OS): AI limits per role — tokens per day or week; a role with no limit ticked is unlimited.
const CAP_LABEL: Record<string, string> = { gp: 'GP', gp2: 'GP2', team: 'Team', family: 'Family', services: 'Services desk', adviser: 'Adviser', founder: 'Founder', investor: 'Investor', client: 'Client', wealth_client: 'Wealth client' }
type CapRow = { role: string; on: boolean; k: number; period: 'day' | 'week' }
const ai = reactive({ open: false, rows: [] as CapRow[], usage: [] as { name: string; used: number; limit: number; period: string }[], busy: false, msg: '' })
async function openAi() { ai.open = !ai.open; if (!ai.open || ai.rows.length) return; try { const r = await $fetch<{ roles: string[]; caps: Record<string, { tokens: number; period: 'day' | 'week' }>; usage: { name: string; used: number; limit: number; period: string }[] }>('/api/admin/ai-caps'); ai.rows = r.roles.map((x) => ({ role: x, on: !!r.caps[x], k: r.caps[x] ? Math.round(r.caps[x].tokens / 1000) : 100, period: r.caps[x]?.period ?? 'day' })); ai.usage = r.usage } catch { ai.msg = 'Could not load.' } }
async function saveAi() { ai.busy = true; ai.msg = ''; try { await $fetch('/api/admin/ai-caps', { method: 'POST', body: { caps: Object.fromEntries(ai.rows.filter((x) => x.on && x.k >= 1).map((x) => [x.role, { tokens: Math.round(x.k) * 1000, period: x.period }])) } }); ai.msg = 'Saved.' } catch { ai.msg = 'Could not save.' } finally { ai.busy = false } }
const kTok = (n: number) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : Math.round(n / 1000) + 'k'
const CO_ROLES = [{ v: 'admin', label: 'Admin · billing, plan and team' }, { v: 'gp', label: 'Founder · every company feature' }, { v: 'team', label: 'Team member · day-to-day work' }]
const CO_LABEL: Record<string, string> = { admin: 'Admin', gp: 'Founder', team: 'Team member' }
const ROLES = computed(() => (isCo.value ? CO_ROLES : AIDI_ROLES).filter((r) => isAdmin.value || r.v !== 'admin'))
async function removeUser(u: { id: string; email: string }) { if (!await askConfirm('Remove ' + u.email + ' from this workspace? They lose access immediately.')) return; try { await $fetch('/api/admin/users/' + u.id, { method: 'DELETE' }); await refresh() } catch (e) { notify((e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not remove.') } }
const label = (r: string) => (isCo.value ? CO_LABEL[r] ?? r : AIDI_ROLES.find((x) => x.v === r)?.label ?? r)
const form = reactive({ full_name: '', email: '', role: 'team', entity_id: '', include_subsidiaries: false, send_email: true })
const busy = ref(false)
// Aidi OS opens on People, contracts & pay; Access (who can sign in) is the second tab.
const ttab = ref<'access' | 'people'>(useRoute().query.t === 'access' ? 'access' : 'people'); watch(ttab, (t) => useRouter().replace({ query: { t } }))
const msg = ref('')
const ok = ref('')
const adding = reactive<Record<string, { role: string; entity_id: string; subs: boolean }>>({})
function errText(e: unknown) { const d = (e as { data?: { data?: { error?: { message?: string } } } }).data; return d?.data?.error?.message ?? 'Something went wrong. Try again.' }
async function run(fn: () => Promise<unknown>, done?: string) {
  busy.value = true; msg.value = ''; ok.value = ''
  try { await fn(); if (done) ok.value = done; await refresh() } catch (e) { msg.value = errText(e) } finally { busy.value = false }
}
const invite = () => run(async () => {
  const r = await $fetch<{ emailed: boolean }>('/api/admin/users', { method: 'POST', body: { ...form } })
  ok.value = r.emailed ? 'Invitation sent to ' + form.email + '.' : 'Access granted to ' + form.email + '. No email was sent.'
  form.full_name = ''; form.email = ''
})
const setRole = (u: TeamUser, action: 'add' | 'remove' | 'subsidiaries', role: string, entity_id: string | null, include_subsidiaries = false) =>
  run(() => $fetch('/api/admin/users/' + u.id + '/roles', { method: 'POST', body: { action, role, entity_id, include_subsidiaries } }))
// Several companies at once: one role per company picked.
async function addRoles(u: TeamUser) { const a = adding[u.id]; if (!a?.role) return; await setRole(u, 'add', a.role, a.entity_id || null, a.subs); adding[u.id] = { role: '', entity_id: '', subs: false } }
// Edit a member's name (admins).
const nameEd = reactive({ id: '', value: '' })
const saveName = (u: TeamUser) => run(async () => { await $fetch('/api/admin/users/' + u.id + '/name', { method: 'POST', body: { full_name: nameEd.value } }); nameEd.id = '' }, 'Name updated.')
const setStatus = async (u: TeamUser, status: 'active' | 'disabled') => {
  if (status === 'disabled' && !await askConfirm('Disable ' + u.email + '? They are signed out immediately.')) return
  return run(() => $fetch('/api/admin/users/' + u.id + '/status', { method: 'POST', body: { status } }))
}
const when = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never')
</script>

<template>
  <CompanyTeam v-if="isCo" />
  <section v-else>
    <p class="label">Administration</p>
    <h1>Team</h1>
    <p class="lead">{{ isCo ? 'Who can sign in and what they see. Changes are logged.' : 'People, contracts, pay and sign-in access. Changes are logged.' }}</p>

    <nav v-if="!isCo" class="ttabs"><button :class="{ on: ttab === 'people' }" @click="ttab = 'people'">People, contracts &amp; pay</button><button :class="{ on: ttab === 'access' }" @click="ttab = 'access'">Access</button></nav>
    <TeamPeople v-if="!isCo && ttab === 'people'" />
    <template v-else>
    <form class="card invite" @submit.prevent="invite">
      <h2>Invite someone</h2>
      <div class="grid">
        <label class="label">Full name<input v-model="form.full_name" required maxlength="200"></label>
        <label class="label">Email<input v-model="form.email" type="email" required maxlength="254"></label>
        <label class="label">Role<select v-model="form.role"><option v-for="r in ROLES" :key="r.v" :value="r.v">{{ r.label }}</option></select></label>
        <label v-if="!isCo" class="label">Limited to company<select v-model="form.entity_id"><option value="">All (group-wide)</option><option v-for="e in entities ?? []" :key="e.id" :value="e.id">{{ e.name }}</option></select></label>
        <label v-if="!isCo && form.entity_id" class="chk"><input v-model="form.include_subsidiaries" type="checkbox"> Also its subsidiaries</label>
      </div>
      <label class="check"><input v-model="form.send_email" type="checkbox"> Email them an invitation</label>
      <button class="btn" type="submit" :disabled="busy">Invite</button>
    </form>
    <section v-if="isAdmin && !isCo" class="card gp2">
      <button type="button" class="gp2h" :aria-expanded="gp2.open" @click="openGp2"><b>Companies GP2 represents</b><span class="muted">GP2 sees these companies' Financials, governing documents and Trusts &amp; governance, nothing else.</span><i aria-hidden="true">{{ gp2.open ? '−' : '+' }}</i></button>
      <div v-if="gp2.open" class="gp2b">
        <label v-for="e in gp2.all" :key="e.id" class="chk"><input v-model="gp2.sel" type="checkbox" :value="e.id"> {{ e.name }}</label>
        <p class="gp2f"><button class="btn sm" :disabled="gp2.busy" @click="saveGp2">{{ gp2.busy ? 'Saving…' : 'Save' }}</button><span class="muted sm">{{ gp2.sel.length }} selected</span><span v-if="gp2.msg" :class="gp2.msg === 'Saved.' ? 'ok' : 'error'">{{ gp2.msg }}</span></p>
      </div>
    </section>
    <section v-if="isAdmin && !isCo" class="card gp2">
      <button type="button" class="gp2h" :aria-expanded="ai.open" @click="openAi"><b>AI limits</b><span class="muted">How much Aidi AI each role can use. One question uses about 20k tokens. Admins are never limited.</span><i aria-hidden="true">{{ ai.open ? '−' : '+' }}</i></button>
      <div v-if="ai.open" class="aib">
        <div v-for="x in ai.rows" :key="x.role" class="air">
          <label class="chk"><input v-model="x.on" type="checkbox"> {{ CAP_LABEL[x.role] ?? x.role }}</label>
          <template v-if="x.on"><input v-model.number="x.k" type="number" min="1" step="10" class="ain" :aria-label="'Thousand tokens for ' + (CAP_LABEL[x.role] ?? x.role)"><span class="muted sm">k tokens</span>
            <select v-model="x.period" :aria-label="'Reset for ' + (CAP_LABEL[x.role] ?? x.role)"><option value="day">per day</option><option value="week">per week</option></select><span class="muted sm">≈ {{ Math.max(1, Math.round(x.k / 20)) }} questions</span></template>
          <span v-else class="muted sm">No limit</span>
        </div>
        <p class="muted sm aiw">Daily limits reset at midnight UTC; weekly ones on Monday. Someone with several roles gets the most generous; any role without a limit means no limit.</p>
        <p class="gp2f"><button class="btn sm" :disabled="ai.busy" @click="saveAi">{{ ai.busy ? 'Saving…' : 'Save' }}</button><span v-if="ai.msg" :class="ai.msg === 'Saved.' ? 'ok' : 'error'">{{ ai.msg }}</span></p>
        <table v-if="ai.usage.length" class="aiu"><caption class="muted sm">Use so far (limited people)</caption><tbody><tr v-for="u in ai.usage" :key="u.name"><td>{{ u.name }}</td><td class="num">{{ kTok(u.used) }} / {{ kTok(u.limit) }} {{ u.period === 'day' ? 'today' : 'this week' }}</td><td><span class="bar"><i :style="{ width: Math.min(100, Math.round(u.used / u.limit * 100)) + '%' }" :class="{ hot: u.used >= u.limit }" /></span></td></tr></tbody></table>
      </div>
    </section>
    <p v-if="msg" class="error" role="alert">{{ msg }}</p><p v-if="ok" class="ok" role="status">{{ ok }}</p>

    <p v-if="error" class="error" role="alert">{{ error.statusCode === 403 ? 'Only admins can manage the team.' : 'Could not load the team.' }}</p>
    <table v-else-if="users?.length" class="table">
      <caption class="scopehint">A company role limits access to that company (and its subsidiaries if ticked). Admins and group-wide roles see everything.</caption>
      <thead><tr><th>Person</th><th>Roles</th><th>Last sign-in</th><th>Access</th></tr></thead>
      <tbody>
        <tr v-for="u in users" :key="u.id" :class="{ off: u.status === 'disabled' }">
          <td><form v-if="nameEd.id === u.id" class="nmf" @submit.prevent="saveName(u)"><input v-model="nameEd.value" maxlength="200" required aria-label="Full name"><button class="btn sm" :disabled="busy || !nameEd.value.trim()">Save</button><button type="button" class="lk" @click="nameEd.id = ''">Cancel</button></form>
            <b v-else>{{ u.full_name }} <button type="button" class="lk nme" title="Edit name" @click="nameEd.id = u.id; nameEd.value = u.full_name">Edit</button></b><span class="sub">{{ u.email }}<template v-if="u.email === me?.email"> · you</template></span></td>
          <td>
            <span v-for="r in u.roles" :key="r.role + (r.entity_id ?? '')" class="chip">
              {{ label(r.role) }}<template v-if="r.entity_name"> · {{ r.entity_name }} <button type="button" class="subs" :class="{ on: r.subsidiaries }" :title="r.subsidiaries ? 'Includes subsidiaries. Click to limit.' : 'This company only. Click to add subsidiaries.'" :disabled="busy" @click="setRole(u, 'subsidiaries', r.role, r.entity_id, !r.subsidiaries)">{{ r.subsidiaries ? '+ subsidiaries' : 'only' }}</button></template>
              <button type="button" :aria-label="'Remove ' + label(r.role)" :disabled="busy" @click="setRole(u, 'remove', r.role, r.entity_id)">×</button>
            </span>
            <span class="add">
              <select v-model="(adding[u.id] ??= { role: '', entity_id: '', subs: false }).role" :aria-label="'Add a role for ' + u.email">
                <option value="">+ Add role</option><option v-for="r in ROLES" :key="r.v" :value="r.v">{{ r.label }}</option>
              </select>
              <template v-if="adding[u.id]?.role">
                <select v-model="adding[u.id]!.entity_id" aria-label="Limit to company"><option value="">All companies</option><option v-for="e in entities ?? []" :key="e.id" :value="e.id">{{ e.name }}</option></select>
                <label v-if="adding[u.id]!.entity_id" class="chk sm"><input v-model="adding[u.id]!.subs" type="checkbox"> + subsidiaries</label>
                <button type="button" class="btn sm" :disabled="busy" @click="addRoles(u)">Add</button>
              </template>
            </span>
          </td>
          <td class="muted">{{ when(u.last_login_at) }}</td>
          <td>
            <button v-if="u.status === 'active'" type="button" class="btn secondary sm" :disabled="busy || u.email === me?.email" @click="setStatus(u, 'disabled')">Disable</button><button v-if="u.email !== me?.email" type="button" class="btn secondary sm danger" :disabled="busy" @click="removeUser(u)">Remove</button>
            <button v-else type="button" class="btn sm" :disabled="busy" @click="setStatus(u, 'active')">Re-enable</button>
          </td>
        </tr>
      </tbody>
    </table>
    </template>
  </section>
</template>

<style scoped>
.lead { color: var(--c-muted); margin: 8px 0 24px; }
.invite { margin-bottom: 16px; }
.invite h2 { margin-bottom: 14px; }
.grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 12px; }
.grid label { display: flex; flex-direction: column; gap: 6px; }
input, select { font: inherit; font-size: 14px; letter-spacing: normal; text-transform: none; color: var(--c-ink); padding: 9px 10px; border: 1px solid var(--c-rule-strong); background: #fff; }
.check { display: flex; gap: 8px; align-items: center; margin-bottom: 14px; }
.table { width: 100%; border-collapse: separate; border-spacing: 0; overflow: hidden; background: #fff; border: 1px solid var(--c-rule); border-radius: var(--radius); margin-top: 16px; }
th { text-align: left; font-size: var(--type-label); letter-spacing: 0; color: var(--c-muted); font-weight: 500; padding: 12px 16px; border-bottom: 1px solid var(--c-rule); }
td { padding: 14px 16px; border-bottom: 1px solid var(--c-rule); vertical-align: top; }
tr.off td { opacity: .55; }
b { color: var(--c-navy); font-weight: 500; }
.sub { display: block; color: var(--c-muted); font-size: 12px; }
.chip { display: inline-flex; align-items: center; gap: 4px; background: var(--c-paper-2); border: 1px solid var(--c-rule); border-radius: var(--radius); padding: 3px 4px 3px 10px; margin: 0 6px 6px 0; font-size: 13px; }
.chip button { background: none; border: 0; cursor: pointer; color: var(--c-muted); font-size: 15px; line-height: 1; padding: 0 4px; }
.add { display: inline-flex; gap: 6px; align-items: center; }
.add select { padding: 4px 6px; font-size: 13px; }
.btn.sm { padding: 5px 10px; font-size: 13px; }
.muted { color: var(--c-muted); } .error { color: var(--c-danger); } .ok { color: var(--c-ok); }
@media (max-width: 1000px) { .grid { grid-template-columns: 1fr 1fr; } } @media (max-width: 600px) { .grid { grid-template-columns: minmax(0, 1fr); } .grid input, .grid select { min-width: 0; width: 100%; } }
.danger { color: var(--c-danger); margin-left: 6px; }
.scopehint { caption-side: top; text-align: left; font-size: 12.5px; color: var(--c-muted); padding: 0 0 10px; }
.subs { background: none; border: 1px solid var(--c-rule-strong); font: inherit; font-size: 11px; padding: 0 5px; margin-left: 4px; cursor: pointer; color: var(--c-muted); } .subs.on { border-color: var(--c-navy); color: var(--c-navy); }
.chk { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; } .chk input { width: auto; } .chk.sm { font-size: 12px; }
.nmf { display: flex; gap: 6px; align-items: center; margin-bottom: 2px; } .nmf input { font: inherit; font-size: 13.5px; padding: 5px 8px; border: 1px solid var(--c-rule-strong); min-width: 0; width: 180px; } .nme { font-size: 12px; font-weight: 400; margin-left: 4px; opacity: .7; } .nme:hover { opacity: 1; }
.lk { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; color: var(--c-blue-deep); cursor: pointer; } .lk:hover { text-decoration: underline; }
.ttabs { display: flex; gap: 24px; border-bottom: 1px solid var(--c-rule); margin: 4px 0 18px; } .ttabs button { background: none; border: 0; border-bottom: 2px solid transparent; padding: 10px 0; font: inherit; font-size: 14px; color: var(--c-muted); cursor: pointer; margin-bottom: -1px; } .ttabs button.on { color: var(--c-ink); border-bottom-color: var(--c-navy); font-weight: 500; }
.gp2 { margin-top: 16px; padding: 0; } .gp2h { width: 100%; display: grid; grid-template-columns: auto 1fr auto; gap: 12px; align-items: baseline; background: none; border: 0; padding: 14px 18px; font: inherit; text-align: left; cursor: pointer; } .gp2h span { font-size: 13px; } .gp2h i { font-style: normal; color: var(--c-muted); }
.gp2b { border-top: 1px solid var(--c-rule); padding: 14px 18px; display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 8px 16px; } .gp2f { grid-column: 1 / -1; display: flex; gap: 12px; align-items: center; margin: 6px 0 0; }
.aib { border-top: 1px solid var(--c-rule); padding: 14px 18px; display: grid; gap: 8px; }
.air { display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; min-height: 34px; } .air .chk { width: 150px; } .ain { width: 90px; } .aiw { margin: 6px 0 0; }
.aiu { width: 100%; border-collapse: collapse; margin-top: 8px; } .aiu caption { text-align: left; padding-bottom: 6px; } .aiu td { padding: 6px 8px 6px 0; border-top: 1px solid var(--c-rule); } .aiu .num { white-space: nowrap; font-variant-numeric: tabular-nums; }
.aiu .bar { display: block; width: 120px; height: 6px; background: var(--c-rule); } .aiu .bar i { display: block; height: 100%; background: var(--c-blue, #2f6fb0); } .aiu .bar i.hot { background: var(--c-red, #b3261e); }
@media (max-width: 600px) { .gp2h { grid-template-columns: 1fr auto; } .gp2h span { grid-column: 1 / -1; } }
</style>
