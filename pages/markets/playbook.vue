<script setup lang="ts">
// The desk's playbook: every rule Public markets trades by, on one page. Valuation inputs (the assumptions every value
// uses), stock signals, limits by risk level, how trades are sized, the ETF list that fills each account's ETF
// target, pre-IPO thresholds, and the themes and house view the AI reads. The AI researches and reviews; these rules
// (never the AI) turn values into signals and trades. Admins and GPs edit it; each save is a new version.
import { fixed, day, ptTime } from '~/shared/market-format'
import type { MarketRules } from '~/shared/trading'
useHead({ title: 'Public markets · Playbook' })
interface Acct { id: string; name: string; owner: string | null; owner_type: string; kind: string; risk: string; model: Record<string, number>; broker: string }
const { data, refresh } = await useFetch<{ rules: MarketRules; defaults: MarketRules; version: { id: string; at: string; by: string | null; note: string | null } | null; history: { id: string; created_at: string; by: string | null; note: string | null }[]; accounts: Acct[]; etf_names: Record<string, string> }>('/api/markets/playbook')
const { data: me } = await useFetch<{ roles: string[] }>('/api/auth/me', { key: 'me' })
const canEdit = computed(() => (me.value?.roles ?? []).some((r) => r === 'admin' || r === 'gp'))

// Valuation inputs (the assumptions): unchanged behaviour, set one at a time with the date it applies from.
interface A { value: number | null; effective_date: string | null; source_url: string | null; set: boolean; set_by: 'person' | 'ai' | null }
interface M { label: string; unit: string; default: number | null; min: number; max: number; help: string }
const { data: as, refresh: refreshAs } = await useFetch<{ ai_on: boolean; current: Record<string, A>; meta: Record<string, M>; history: { key: string; value: number; effective_date: string; source_url: string | null; note: string | null; created_at: string; by: string | null }[]; rates: { DGS10: { value: number; d: string } | null; DTB3: { value: number; d: string } | null } }>('/api/markets/assumptions')
const today = new Date().toISOString().slice(0, 10)
const af = reactive({ open: false, key: '', value: '' as string | number, effective_date: today, source_url: '', note: '', busy: false, msg: '' })
const setA = (k: string) => Object.assign(af, { open: true, key: k, value: as.value?.current[k]?.value ?? '', effective_date: today, source_url: '', note: '', busy: false, msg: '' })
async function saveA() {
  af.busy = true; af.msg = ''
  try { await $fetch('/api/markets/assumptions', { method: 'POST', body: { key: af.key, value: Number(af.value), effective_date: af.effective_date, source_url: af.source_url || null, note: af.note || null } }); af.open = false; await refreshAs() }
  catch (e) { af.msg = err(e) } finally { af.busy = false }
}
const showA = (k: string, v: number | null) => (v == null ? 'Not set' : fixed(v, as.value?.meta[k]?.unit === 'years' ? 0 : 2) + (as.value?.meta[k]?.unit === '%' ? '%' : ' ' + (as.value?.meta[k]?.unit ?? '')))

// The rules: shown as they are, or edited as a draft and saved together as a new version.
const editing = ref(false), draft = ref<MarketRules | null>(null), note = ref(''), busy = ref(false), msg = ref(''), ok = ref('')
const R = computed(() => (editing.value ? draft.value : data.value?.rules) ?? null)
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
function startEdit() { if (!data.value) return; draft.value = clone(data.value.rules); note.value = ''; msg.value = ''; ok.value = ''; editing.value = true }
function cancel() { editing.value = false; draft.value = null; msg.value = '' }
const dirty = computed(() => editing.value && !!draft.value && !!data.value && JSON.stringify(draft.value) !== JSON.stringify(data.value.rules))
const err = (e: unknown) => (e as { data?: { error?: { message?: string } } }).data?.error?.message ?? 'Could not save.'
async function save() {
  if (!draft.value) return
  busy.value = true; msg.value = ''
  try { await $fetch('/api/markets/playbook', { method: 'POST', body: { rules: draft.value, note: note.value || null } }); editing.value = false; draft.value = null; ok.value = 'Saved as a new version. New trades and signals use it from now.'; await refresh() }
  catch (e) { msg.value = err(e) } finally { busy.value = false }
}
function useDefaults() { if (data.value) draft.value = clone(data.value.defaults) }

// Signal ladders: the margin-of-safety scale from −40% to +40%, each zone sized to its range.
const LO = -40, HI = 40
const at = (x: number) => ((Math.min(HI, Math.max(LO, x)) - LO) / (HI - LO)) * 100
const ladder = computed(() => { const s = R.value?.signal; if (!s) return []; return [
  { k: 'sell', l: 'Sell', from: LO, to: s.sell }, { k: 'trim', l: 'Trim', from: s.sell, to: s.trim }, { k: 'hold', l: 'Hold', from: s.trim, to: s.buy },
  { k: 'buy', l: 'Buy', from: s.buy, to: s.strong }, { k: 'strong', l: 'Strong buy', from: s.strong, to: HI }].map((z) => ({ ...z, w: Math.max(0, at(z.to) - at(z.from)) })) })
const pladder = computed(() => { const p = R.value?.private; if (!p) return []; return [
  { k: 'sell', l: 'Pass', from: LO, to: p.hold }, { k: 'hold', l: 'Hold', from: p.hold, to: p.buy }, { k: 'buy', l: 'Buy', from: p.buy, to: p.strong }, { k: 'strong', l: 'Strong buy', from: p.strong, to: HI }].map((z) => ({ ...z, w: Math.max(0, at(z.to) - at(z.from)) })) })
const pctS = (x: number) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x) + '%'

const LIMITS: [keyof MarketRules['risk'][string], string, string][] = [['single', 'One company', 'The most in any one stock'], ['crypto', 'Crypto', 'The most in crypto'], ['private', 'Pre-IPO', 'The most in private companies (SPVs)'], ['cash', 'Cash floor', 'The least kept in cash']]
const etfTotal = computed(() => (R.value?.etf.core ?? []).reduce((a, c) => a + (Number(c.weight) || 0), 0))
const SHADES = ['#0c1a2e', '#1c547d', '#2675b0', '#5fa8d3', '#2da7c3', '#1a4b72', '#9cc3df', '#3d4148']
function addEtf() { draft.value?.etf.core.push({ symbol: '', weight: 0, why: '' }) }
function evenOut() { const c = draft.value?.etf.core; if (!c?.length) return; const w = Math.floor(100 / c.length); c.forEach((x, i) => { x.weight = i === c.length - 1 ? 100 - w * (c.length - 1) : w }) }
const newTheme = ref('')
function addTheme() { const t = newTheme.value.trim(); if (t && draft.value && !draft.value.themes.includes(t)) draft.value.themes.push(t); newTheme.value = '' }

const MIX: [string, string, string][] = [['stocks', 'Stocks', '#1c547d'], ['etf', 'ETFs', '#5fa8d3'], ['crypto', 'Crypto', '#0c1a2e'], ['cash', 'Cash', '#d9dde2']]
const OWN: Record<string, string> = { entity: 'Company', client: 'Client', plan: 'Retirement plan' }
const SECTIONS: [string, string][] = [['valuation', 'Valuation inputs'], ['signals', 'Stock signals'], ['limits', 'Risk limits'], ['sizing', 'Trade sizing'], ['etfs', 'Income ETFs'], ['private', 'Pre-IPO'], ['ai', 'Themes for the AI'], ['accounts', 'Accounts'], ['changes', 'Changes']]
</script>

<template>
  <section class="pb">
    <MarketsNav />
    <header class="hd">
      <div><p class="label">Public markets</p><h1>Playbook</h1><p class="lead">The rules the desk trades by. The AI researches and reviews each name; these rules, not the AI, turn values into signals and trades. Change a rule and every new signal and proposed trade follows it.</p></div>
      <div class="ver">
        <span class="vk">In force</span>
        <b>{{ data?.version ? 'Saved ' + day(data.version.at) : 'Defaults' }}</b>
        <span v-if="data?.version" class="mut">{{ data.version.by ?? 'Someone' }}{{ data.version.note ? ' · ' + data.version.note : '' }}</span>
        <button v-if="canEdit && !editing" class="btn" type="button" @click="startEdit">Edit rules</button>
      </div>
    </header>
    <p v-if="ok" class="okm" role="status">{{ ok }}</p>

    <div v-if="data && R" class="lay">
      <nav class="toc" aria-label="Sections"><a v-for="[id, l] in SECTIONS" :key="id" :href="'#' + id">{{ l }}</a></nav>
      <div class="col">

        <section id="valuation" class="sec">
          <div class="sh"><h2>Valuation inputs</h2><p>What every value uses. The AI sets the market risk premium each month from its published source; the rest keep their defaults unless changed here. Each applies from its date, and earlier values are kept.</p></div>
          <div v-if="as" class="tbl"><table data-nosearch><thead><tr><th>Input</th><th class="n">In force</th><th>Since</th><th>Source</th><th /></tr></thead>
            <tbody><tr v-for="(m, k) in as.meta" :key="k">
              <td><b>{{ m.label }}</b><InfoTip :text="m.help" /><em v-if="k === 'mrp_us' && !as.current[k]?.set" class="need">{{ as.ai_on ? 'The AI is looking it up now; reload in a minute' : 'Needed for any stock value' }}</em></td>
              <td class="n num">{{ showA(k as string, as.current[k]?.value ?? null) }}<em v-if="!as.current[k]?.set && as.current[k]?.value != null">default</em><em v-else-if="as.current[k]?.set_by === 'ai'">set by AI</em></td>
              <td>{{ as.current[k]?.effective_date ? day(as.current[k]!.effective_date!) : '—' }}</td>
              <td class="src"><a v-if="as.current[k]?.source_url" :href="as.current[k]!.source_url!" target="_blank" rel="noopener">{{ as.current[k]!.source_url!.replace(/^https?:\/\/(www\.)?/, '').slice(0, 34) }} ↗</a><span v-else class="mut">—</span></td>
              <td class="n"><button v-if="canEdit" class="lk" type="button" @click="setA(k as string)">Set</button></td></tr></tbody></table>
            <p class="foot">10-year Treasury <b class="num">{{ as.rates.DGS10 ? fixed(as.rates.DGS10.value, 2) + '%' : '—' }}</b> discounts cash flows · 3-month T-bill <b class="num">{{ as.rates.DTB3 ? fixed(as.rates.DTB3.value, 2) + '%' : '—' }}</b> is used for beta · from FRED, daily</p></div>
        </section>

        <section id="signals" class="sec">
          <div class="sh"><h2>Stock signals</h2><p>From the margin of safety: how far the price sits below our value. A strong buy also needs the expected return to beat the required return by the edge, and current filings.</p></div>
          <div class="lad"><div v-for="z in ladder" :key="z.k" class="z" :class="z.k" :style="{ flexBasis: z.w + '%' }"><span>{{ z.l }}</span></div></div>
          <div class="ticks"><span v-for="t in [-40, -20, 0, 20, 40]" :key="t" :style="{ left: at(t) + '%' }">{{ pctS(t) }}</span></div>
          <div class="kv5">
            <label><span>Strong buy at</span><b v-if="!editing" class="num">{{ pctS(R.signal.strong) }}</b><input v-else v-model.number="draft!.signal.strong" type="number" step="1"></label>
            <label><span>Buy at</span><b v-if="!editing" class="num">{{ pctS(R.signal.buy) }}</b><input v-else v-model.number="draft!.signal.buy" type="number" step="1"></label>
            <label><span>Trim below</span><b v-if="!editing" class="num">{{ pctS(R.signal.trim) }}</b><input v-else v-model.number="draft!.signal.trim" type="number" step="1"></label>
            <label><span>Sell below</span><b v-if="!editing" class="num">{{ pctS(R.signal.sell) }}</b><input v-else v-model.number="draft!.signal.sell" type="number" step="1"></label>
            <label><span>Strong-buy edge</span><b v-if="!editing" class="num">{{ R.signal.edge }} pts</b><input v-else v-model.number="draft!.signal.edge" type="number" step="0.5"></label>
          </div>
        </section>

        <section id="limits" class="sec">
          <div class="sh"><h2>Risk limits</h2><p>Each account trades under its risk level. A trade that would break a limit is not proposed.</p></div>
          <div class="tbl"><table data-nosearch><thead><tr><th>Risk level</th><th v-for="[k, l, h] in LIMITS" :key="k" class="n">{{ l }}<InfoTip :text="h" /></th></tr></thead>
            <tbody><tr v-for="(l, code) in R.risk" :key="code"><td><b>{{ l.label }}</b><em>{{ data.accounts.filter((a) => a.risk === code).length || 'No' }} account{{ data.accounts.filter((a) => a.risk === code).length === 1 ? '' : 's' }}</em></td>
              <td v-for="[k] in LIMITS" :key="k" class="n"><template v-if="!editing"><span class="cell"><i class="mb"><i :style="{ width: Math.min(100, (l[k] as number) * (k === 'cash' ? 2 : 4)) + '%' }" /></i><b class="num">{{ l[k] }}%</b></span></template><input v-else v-model.number="(draft!.risk[code] as any)[k]" class="sm" type="number" min="0" max="100" step="1"></td></tr></tbody></table></div>
        </section>

        <section id="sizing" class="sec">
          <div class="sh"><h2>Trade sizing</h2><p>How far a signal moves a position, the smallest trade worth placing, and the cushion on limit prices so an order fills.</p></div>
          <div class="tiles">
            <label class="tile"><span>Strong buy adds</span><b v-if="!editing" class="num">+{{ R.sizing.strong_add }} pts</b><input v-else v-model.number="draft!.sizing.strong_add" type="number" min="0" step="0.5"><em>of the account, up to the one-company limit</em></label>
            <label class="tile"><span>Buy adds</span><b v-if="!editing" class="num">+{{ R.sizing.buy_add }} pts</b><input v-else v-model.number="draft!.sizing.buy_add" type="number" min="0" step="0.5"><em>best margin of safety first</em></label>
            <label class="tile"><span>Trim takes off</span><b v-if="!editing" class="num">−{{ R.sizing.trim_by }} pts</b><input v-else v-model.number="draft!.sizing.trim_by" type="number" min="0" step="0.5"><em>a sell signal sells it all</em></label>
            <div class="tile"><span>Smallest trade</span><b v-if="!editing" class="num">${{ R.sizing.min_trade.toLocaleString('en-US') }} or {{ R.sizing.min_trade_pct }}%</b><span v-else class="pair"><input v-model.number="draft!.sizing.min_trade" type="number" min="0" step="50" aria-label="Smallest trade in dollars"><input v-model.number="draft!.sizing.min_trade_pct" type="number" min="0" step="0.1" aria-label="Smallest trade as percent of the account"></span><em>whichever is larger</em></div>
            <div class="tile"><span>Limit-price cushion</span><b v-if="!editing" class="num">{{ R.sizing.stock_slip }}% · {{ R.sizing.crypto_slip }}%</b><span v-else class="pair"><input v-model.number="draft!.sizing.stock_slip" type="number" min="0" step="0.05" aria-label="Stocks and ETFs"><input v-model.number="draft!.sizing.crypto_slip" type="number" min="0" step="0.05" aria-label="Crypto"></span><em>stocks and ETFs · crypto</em></div>
          </div>
        </section>

        <section id="etfs" class="sec">
          <div class="sh"><h2>Income ETFs</h2><p>The ETF part of each account's target mix is filled from this list, by weight. Drift inside the band is left alone; well above the target, ETFs are trimmed back.</p></div>
          <div class="stack" aria-hidden="true"><i v-for="(c, i) in R.etf.core" :key="i" :style="{ flexBasis: (etfTotal ? (c.weight / etfTotal) * 100 : 0) + '%', background: SHADES[i % SHADES.length] }" :title="c.symbol + ' ' + c.weight + '%'" /></div>
          <div class="tbl"><table data-nosearch><thead><tr><th>ETF</th><th class="n">Weight</th><th>Why it is on the list</th><th v-if="editing" /></tr></thead>
            <tbody><tr v-for="(c, i) in R.etf.core" :key="i">
              <td><template v-if="!editing"><span class="sw" :style="{ background: SHADES[i % SHADES.length] }" /><NuxtLink :to="'/markets/' + c.symbol" class="sym">{{ c.symbol }}</NuxtLink><em>{{ data.etf_names[c.symbol] ?? '' }}</em></template><input v-else v-model="draft!.etf.core[i]!.symbol" class="sm up" maxlength="12" placeholder="TOTL" aria-label="Symbol" @blur="draft!.etf.core[i]!.symbol = draft!.etf.core[i]!.symbol.trim().toUpperCase()"></td>
              <td class="n"><b v-if="!editing" class="num">{{ c.weight }}%</b><input v-else v-model.number="draft!.etf.core[i]!.weight" class="sm" type="number" min="0" max="100" step="1" aria-label="Weight"></td>
              <td class="why"><span v-if="!editing">{{ c.why || '—' }}</span><input v-else v-model="draft!.etf.core[i]!.why" maxlength="200" aria-label="Why"></td>
              <td v-if="editing" class="n"><button class="lk red" type="button" @click="draft!.etf.core.splice(i, 1)">Remove</button></td></tr></tbody></table>
            <div class="foot row"><span>Total <b class="num" :class="{ bad: Math.round(etfTotal) !== 100 }">{{ Math.round(etfTotal) }}%</b> · band <b v-if="!editing" class="num">±{{ R.etf.band }} pts</b><input v-else v-model.number="draft!.etf.band" class="sm" type="number" min="0" max="20" step="0.5" aria-label="Band"></span>
              <span v-if="editing" class="acts"><button class="lk" type="button" @click="evenOut">Spread evenly</button><button class="lk" type="button" @click="addEtf">+ Add an ETF</button></span></div></div>
        </section>

        <section id="private" class="sec">
          <div class="sh"><h2>Pre-IPO</h2><p>From the gap between our base value and what an investor pays after the SPV's fee. A signal decides how much of an account's pre-IPO room a deal may take.</p></div>
          <div class="lad"><div v-for="z in pladder" :key="z.k" class="z" :class="z.k" :style="{ flexBasis: z.w + '%' }"><span>{{ z.l }}</span></div></div>
          <div class="ticks"><span v-for="t in [-40, -20, 0, 20, 40]" :key="t" :style="{ left: at(t) + '%' }">{{ pctS(t) }}</span></div>
          <div class="kv5">
            <label><span>Strong buy at</span><b v-if="!editing" class="num">{{ pctS(R.private.strong) }}</b><input v-else v-model.number="draft!.private.strong" type="number" step="1"></label>
            <label><span>Buy at</span><b v-if="!editing" class="num">{{ pctS(R.private.buy) }}</b><input v-else v-model.number="draft!.private.buy" type="number" step="1"></label>
            <label><span>Pass below</span><b v-if="!editing" class="num">{{ pctS(R.private.hold) }}</b><input v-else v-model.number="draft!.private.hold" type="number" step="1"></label>
            <label><span>Strong buy uses</span><b v-if="!editing" class="num">{{ R.private.strong_share }}%</b><input v-else v-model.number="draft!.private.strong_share" type="number" min="0" max="100" step="5"><em>of the room</em></label>
            <label><span>Buy uses</span><b v-if="!editing" class="num">{{ R.private.buy_share }}%</b><input v-else v-model.number="draft!.private.buy_share" type="number" min="0" max="100" step="5"><em>of the room</em></label>
          </div>
        </section>

        <section id="ai" class="sec">
          <div class="sh"><h2>Themes for the AI</h2><p>What the desk is looking for. The AI reads these in every review and says how a name fits; they never change its numbers or the rules above.</p></div>
          <div class="chips"><span v-for="(t, i) in R.themes" :key="i" class="chip">{{ t }}<button v-if="editing" type="button" :aria-label="'Remove ' + t" @click="draft!.themes.splice(i, 1)">×</button></span><span v-if="!R.themes.length" class="mut">No themes yet.</span></div>
          <form v-if="editing" class="addt" @submit.prevent="addTheme"><input v-model="newTheme" maxlength="300" placeholder="e.g. Companies supplying power and cooling to data centres"><button class="btn secondary" type="submit" :disabled="!newTheme.trim()">Add theme</button></form>
          <div class="hv"><span class="vk">House view</span><p v-if="!editing" class="note">{{ R.notes || 'None written yet.' }}</p><textarea v-else v-model="draft!.notes" rows="5" maxlength="4000" placeholder="How the desk sees the market now, what to favour or avoid, in plain words." /></div>
        </section>

        <section id="accounts" class="sec">
          <div class="sh"><h2>Accounts</h2><p>Each account's risk level and target mix. Change them on the account.</p></div>
          <div v-if="data.accounts.length" class="tbl"><table data-nosearch><thead><tr><th>Account</th><th>Risk level</th><th>Target mix</th><th class="n">One company</th><th class="n">Cash floor</th></tr></thead>
            <tbody><tr v-for="a in data.accounts" :key="a.id"><td><NuxtLink :to="'/markets/accounts/' + a.id" class="sym">{{ a.name }}</NuxtLink><em>{{ [OWN[a.owner_type] ?? a.owner_type, a.owner, a.broker].filter(Boolean).join(' · ') }}</em></td>
              <td>{{ R.risk[a.risk]?.label ?? a.risk }}</td>
              <td><div class="mix"><i v-for="[k, , c] in MIX" :key="k" :style="{ flexBasis: (a.model?.[k] ?? 0) + '%', background: c }" /></div><em class="mixl">{{ MIX.filter(([k]) => a.model?.[k]).map(([k, l]) => l + ' ' + a.model[k] + '%').join(' · ') }}</em></td>
              <td class="n num">{{ R.risk[a.risk]?.single ?? '—' }}%</td><td class="n num">{{ R.risk[a.risk]?.cash ?? '—' }}%</td></tr></tbody></table></div>
          <p v-else class="mut sm">No accounts yet. Add one in <NuxtLink to="/markets/accounts">Accounts</NuxtLink>.</p>
        </section>

        <section id="changes" class="sec">
          <div class="sh"><h2>Changes</h2><p>Every saved version of the rules, and every change to a valuation input.</p></div>
          <div class="tbl"><table data-nosearch><thead><tr><th>When</th><th>What</th><th>By</th><th>Note</th></tr></thead>
            <tbody>
              <tr v-for="h in data.history" :key="h.id"><td class="nw">{{ ptTime(h.created_at) }}</td><td>Rules saved</td><td>{{ h.by ?? '—' }}</td><td class="mut">{{ h.note ?? '' }}</td></tr>
              <tr v-for="h in as?.history ?? []" :key="h.created_at + h.key"><td class="nw">{{ ptTime(h.created_at) }}</td><td>{{ as?.meta[h.key]?.label ?? h.key }} → <b class="num">{{ showA(h.key, h.value) }}</b> from {{ day(h.effective_date) }}</td><td>{{ h.by ?? '—' }}</td><td class="mut">{{ h.note ?? '' }}</td></tr>
              <tr v-if="!data.history.length && !(as?.history ?? []).length"><td colspan="4" class="mut">No changes yet: the defaults are in force.</td></tr></tbody></table></div>
        </section>
      </div>
    </div>

    <div v-if="editing" class="bar" role="region" aria-label="Save the rules">
      <span class="bs">{{ dirty ? 'Unsaved changes' : 'No changes yet' }}</span>
      <input v-model="note" maxlength="500" placeholder="What changed and why (optional)" aria-label="Note">
      <p v-if="msg" class="error" role="alert">{{ msg }}</p>
      <button class="lk" type="button" @click="useDefaults">Use the defaults</button>
      <button class="btn secondary" type="button" @click="cancel">Cancel</button>
      <button class="btn" type="button" :disabled="!dirty || busy" @click="save">{{ busy ? 'Saving…' : 'Save as new version' }}</button>
    </div>

    <AppModal :open="af.open" :title="as?.meta[af.key]?.label ?? 'Set'" @close="af.open = false">
      <form id="asf" class="af" @submit.prevent="saveA">
        <p class="mut sm">{{ as?.meta[af.key]?.help }}</p>
        <div class="g2"><label class="fld"><span>Value{{ as?.meta[af.key]?.unit === '%' ? ' (%)' : as?.meta[af.key]?.unit === 'years' ? ' (years)' : '' }}</span><input v-model="af.value" type="number" step="0.01" :min="as?.meta[af.key]?.min" :max="as?.meta[af.key]?.max" required></label>
          <label class="fld"><span>Applies from</span><input v-model="af.effective_date" type="date" required></label></div>
        <label class="fld"><span>Source {{ af.key === 'mrp_us' ? '' : '(optional)' }}</span><input v-model="af.source_url" type="url" placeholder="https://…" :required="af.key === 'mrp_us'"></label>
        <label class="fld"><span>Note (optional)</span><input v-model="af.note" maxlength="500"></label>
        <p v-if="af.msg" class="error">{{ af.msg }}</p>
      </form>
      <template #foot><button type="button" class="btn secondary" @click="af.open = false">Cancel</button><button class="btn" type="submit" form="asf" :disabled="af.busy">{{ af.busy ? 'Saving…' : 'Save' }}</button></template>
    </AppModal>
  </section>
</template>

<style scoped>
.pb { display: flex; flex-direction: column; gap: 18px; padding-bottom: 80px; }
.hd { display: flex; justify-content: space-between; gap: 24px; align-items: flex-end; flex-wrap: wrap; }
.hd h1 { margin: 2px 0 6px; } .lead { margin: 0; color: var(--c-muted); font-size: 14px; max-width: 680px; line-height: 1.55; }
.ver { display: grid; gap: 2px; justify-items: end; text-align: right; font-size: 13px; } .ver .btn { margin-top: 8px; }
.vk { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--c-muted); }
.num { font-variant-numeric: tabular-nums; font-feature-settings: 'tnum'; }
.mut { color: var(--c-muted); } .sm { font-size: 12.5px; } .okm { margin: 0; padding: 10px 14px; background: var(--c-signal-soft); color: var(--c-blue-deep); font-size: 13.5px; }
.lay { display: grid; grid-template-columns: 180px minmax(0, 1fr); gap: 28px; align-items: start; }
.toc { position: sticky; top: 16px; display: flex; flex-direction: column; border-left: 1px solid var(--c-rule-strong); }
.toc a { font-size: 13px; color: var(--c-ink-soft); text-decoration: none; padding: 6px 0 6px 14px; margin-left: -1px; border-left: 2px solid transparent; } .toc a:hover { color: var(--c-ink); border-left-color: var(--c-blue-deep); }
.col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sec { background: #fff; border: 1px solid var(--c-line-soft); padding: 20px 22px; scroll-margin-top: 16px; }
.sh { margin-bottom: 14px; } .sh h2 { margin: 0 0 4px; font-size: 18px; } .sh p { margin: 0; color: var(--c-muted); font-size: 13.5px; max-width: 720px; line-height: 1.5; }
.tbl { overflow-x: auto; } table { width: 100%; border-collapse: collapse; font-size: 14px; }
th { text-align: left; font-size: 11.5px; font-weight: 500; letter-spacing: .04em; text-transform: uppercase; color: var(--c-muted); padding: 8px 10px; border-bottom: 1px solid var(--c-rule-strong); white-space: nowrap; }
td { padding: 10px; border-bottom: 1px solid var(--c-line-soft); vertical-align: middle; } tbody tr:last-child td { border-bottom: 0; }
td em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); } td em.need { color: var(--c-warn); } .n { text-align: right; white-space: nowrap; } .nw { white-space: nowrap; }
.src a, .sym { color: var(--c-blue-deep); text-decoration: none; } .sym { font-weight: 600; }
.foot { margin: 12px 0 0; font-size: 12.5px; color: var(--c-muted); } .foot b { color: var(--c-ink); } .foot.row { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; } .bad { color: var(--c-danger) !important; }
.lk { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; color: var(--c-blue-deep); cursor: pointer; } .lk.red { color: var(--c-danger); } .acts { display: flex; gap: 16px; }
input, textarea { font: inherit; font-size: 14px; padding: 7px 9px; border: 1px solid var(--c-rule-strong); background: #fff; color: var(--c-ink); border-radius: 0; width: 100%; box-sizing: border-box; }
input:focus, textarea:focus { outline: none; border-color: var(--c-blue-deep); box-shadow: 0 0 0 3px var(--c-signal-soft); }
input.sm { width: 76px; text-align: right; padding: 5px 7px; } input.up { text-transform: uppercase; text-align: left; width: 96px; } td.why input { min-width: 220px; }
/* Ladders */
.lad { display: flex; height: 34px; gap: 2px; } .z { display: flex; align-items: center; justify-content: center; min-width: 0; overflow: hidden; font-size: 12px; font-weight: 500; white-space: nowrap; }
.z.sell { background: #f6dcd9; color: var(--c-danger); } .z.trim { background: #fbe9e5; color: #8a2a1f; } .z.hold { background: var(--c-paper-2); color: var(--c-ink-soft); } .z.buy { background: #cfe0ee; color: var(--c-blue-deep); } .z.strong { background: var(--c-blue-deep); color: #fff; }
.ticks { position: relative; height: 18px; margin-top: 4px; font-size: 11px; color: var(--c-muted); } .ticks span { position: absolute; transform: translateX(-50%); } .ticks span:first-child { transform: none; } .ticks span:last-child { transform: translateX(-100%); }
.kv5 { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0; margin-top: 14px; border-top: 1px solid var(--c-line-soft); }
.kv5 label { display: flex; flex-direction: column; gap: 4px; padding: 12px 12px 0 0; } .kv5 label + label { padding-left: 12px; border-left: 1px solid var(--c-line-soft); }
.kv5 span, .tile > span:first-child { font-size: 12px; color: var(--c-muted); } .kv5 b { font-size: 20px; font-weight: 600; } .kv5 em, .tile em { font-style: normal; font-size: 12px; color: var(--c-muted); }
/* Limits */
.cell { display: inline-flex; align-items: center; gap: 10px; justify-content: flex-end; } .mb { display: inline-block; width: 64px; height: 6px; background: var(--c-paper-2); position: relative; } .mb i { position: absolute; inset: 0 auto 0 0; background: var(--c-blue-deep); }
/* Sizing */
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
.tile { display: flex; flex-direction: column; gap: 6px; padding: 14px; background: var(--c-paper-3); border: 1px solid var(--c-line-soft); } .tile b { font-size: 19px; font-weight: 600; } .pair { display: flex; gap: 6px; }
/* ETFs */
.stack { display: flex; height: 10px; gap: 2px; margin-bottom: 12px; } .stack i { min-width: 2px; } .sw { display: inline-block; width: 8px; height: 8px; margin-right: 8px; vertical-align: 1px; }
td.why { color: var(--c-ink-soft); font-size: 13.5px; }
/* Themes */
.chips { display: flex; flex-wrap: wrap; gap: 8px; } .chip { display: inline-flex; align-items: center; gap: 8px; padding: 7px 12px; background: var(--c-signal-soft); color: var(--c-blue-deep); font-size: 13.5px; line-height: 1.35; }
.chip button { background: none; border: 0; color: inherit; font-size: 16px; line-height: 1; cursor: pointer; padding: 0; }
.addt { display: flex; gap: 8px; margin-top: 10px; } .addt .btn { flex: none; }
.hv { margin-top: 16px; display: flex; flex-direction: column; gap: 6px; } .note { margin: 0; white-space: pre-wrap; font-size: 14px; line-height: 1.6; color: var(--c-ink-soft); }
/* Accounts */
.mix { display: flex; width: 160px; height: 8px; gap: 1px; background: var(--c-paper-2); } .mix i { min-width: 0; } .mixl { margin-top: 4px; }
/* Save bar */
.bar { position: sticky; bottom: 0; z-index: 5; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 16px; background: var(--c-navy); color: #fff; box-shadow: 0 -8px 24px rgba(12, 26, 46, .18); }
.bar .bs { font-size: 13px; font-weight: 500; } .bar input { flex: 1 1 240px; width: auto; border-color: rgba(255,255,255,.25); background: rgba(255,255,255,.08); color: #fff; } .bar input::placeholder { color: rgba(255,255,255,.55); }
.bar .lk { color: #9cc3df; } .bar .btn.secondary { background: transparent; color: #fff; border-color: rgba(255,255,255,.4); } .bar .btn:not(.secondary) { background: #fff; color: var(--c-navy); } .bar .error { color: #ffb4ab; margin: 0; flex-basis: 100%; order: 9; font-size: 13px; }
/* Modal */
.af { display: grid; gap: 14px; } .fld { display: flex; flex-direction: column; gap: 6px; } .fld > span { font-size: 13px; font-weight: 500; color: var(--c-ink-soft); } .g2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; } .error { color: var(--c-danger); margin: 0; }
@media (max-width: 960px) { .lay { grid-template-columns: 1fr; } .toc { position: static; flex-direction: row; flex-wrap: wrap; border-left: 0; gap: 4px 14px; } .toc a { padding: 4px 0; border-left: 0; } }
@media (max-width: 680px) { .kv5 { grid-template-columns: repeat(2, minmax(0, 1fr)); } .kv5 label + label { border-left: 0; padding-left: 0; } .ver { justify-items: start; text-align: left; } .g2 { grid-template-columns: 1fr; } }
</style>
