<script setup lang="ts">
// Wealth management → Gold & metals: value and mix, holdings grouped by owner, metal or vault, live spot prices and where it's stored.
interface Item { id: string; name: string; client: string | null; wm_client_id?: string | null; platform?: string | null; as_of?: string | null; cost: number | null; current_value: number | null; currency: string; meta?: Record<string, any> | null }
interface M { price: number; as_of: string; live?: boolean; day_change_pct: number | null }
const props = defineProps<{ items: Item[]; spotAsOf?: string | null; canEdit?: boolean }>()
const emit = defineEmits<{ add: []; edit: [Item]; changed: [] }>()
const { data: mk } = await useFetch<{ metals: { gold: M | null; silver: M | null } }>('/api/wm/market', { key: 'wm-market-all' })
const LABEL: Record<string, string> = { gold: 'Gold', silver: 'Silver', platinum: 'Platinum', palladium: 'Palladium' }
const SYM: Record<string, string> = { gold: 'Au', silver: 'Ag', platinum: 'Pt', palladium: 'Pd' }
const metalOf = (m: Item) => String(m.meta?.metal ?? 'gold').toLowerCase()
const oz = (m: Item) => Number(m.meta?.ounces ?? 0)
const usd = (v: number) => (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 })
const ozs = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 })
const day = (d?: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00:00Z' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: undefined }) : '')
const tot = computed(() => { let v = 0, c = 0, cv = 0; for (const m of props.items) { v += m.current_value ?? 0; if (m.cost != null && m.current_value != null) { c += m.cost; cv += m.current_value } } return { v, c, gain: cv - c } })
const byMetal = computed(() => { const g: Record<string, { oz: number; v: number }> = {}; for (const m of props.items) { const k = metalOf(m); g[k] ??= { oz: 0, v: 0 }; g[k].oz += oz(m); g[k].v += m.current_value ?? 0 } return Object.entries(g).sort((a, b) => b[1].v - a[1].v) })
const COL: Record<string, string> = { gold: '#c9a23a', silver: '#a9afb6', platinum: '#6e757e', palladium: '#8b8f96' }
const by = ref<'owner' | 'metal' | 'vault'>('owner')
const vaultOf = (m: Item) => m.meta?.vault || 'Storage not set'
const groups = computed(() => { const g = new Map<string, Item[]>(); for (const m of props.items) { const k = by.value === 'owner' ? (m.client ?? 'Group (The Aidi Group)') : by.value === 'metal' ? (LABEL[metalOf(m)] ?? metalOf(m)) : vaultOf(m); if (!g.has(k)) g.set(k, []); g.get(k)!.push(m) } return [...g.entries()].map(([k, list]) => ({ k, list: list.sort((a, b) => (b.current_value ?? 0) - (a.current_value ?? 0)), v: list.reduce((s, m) => s + (m.current_value ?? 0), 0) })).sort((a, b) => (a.k.startsWith('Group') ? -1 : b.k.startsWith('Group') ? 1 : b.v - a.v)) })
const vaults = computed(() => { const g = new Map<string, { oz: number; n: number; dealers: Set<string>; home: boolean }>(); for (const m of props.items) { const k = vaultOf(m); const x = g.get(k) ?? { oz: 0, n: 0, dealers: new Set<string>(), home: false }; x.oz += oz(m); x.n++; const d = m.meta?.dealer ?? m.platform; if (d) x.dealers.add(d); if (/home|safe|house/i.test(k) || k === 'Storage not set') x.home = true; g.set(k, x) } return [...g.entries()].sort((a, b) => b[1].oz - a[1].oz) })
const stale = (m: Item) => m.meta?.valuation !== 'spot' && !!m.as_of && Date.now() - Date.parse(m.as_of) > 45 * 864e5
// Spot: live from the market feed; revalue sets today's prices on every "spot" holding. Prices can be typed by hand.
const hand = ref(false), busy = ref(false), msg = ref('')
const sp = reactive({ gold: null as number | null, silver: null as number | null })
watchEffect(() => { if (!hand.value) { sp.gold = mk.value?.metals.gold?.price ?? null; sp.silver = mk.value?.metals.silver?.price ?? null } })
async function revalue() {
  busy.value = true; msg.value = ''
  try { const r = await $fetch<{ revalued: number }>('/api/wm/metals/revalue', { method: 'POST', body: { gold: sp.gold || null, silver: sp.silver || null } }); msg.value = r.revalued + ' holding' + (r.revalued === 1 ? '' : 's') + ' revalued.'; hand.value = false; emit('changed') } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not revalue.' } finally { busy.value = false }
}
const spots = computed(() => (['gold', 'silver'] as const).map((k) => ({ k, m: mk.value?.metals[k] ?? null })))
</script>
<template>
  <div class="wmm">
    <EmptyState v-if="!items.length" icon="gem" title="No gold or metals yet" text="Add bars and coins held for the group or a client. Spot-priced holdings revalue from the live gold and silver price." card>
      <button v-if="canEdit" class="btn" type="button" @click="emit('add')">Add metal</button></EmptyState>
    <template v-else>
      <div class="msum">
        <div class="mv"><span>Metals value</span><b>{{ usd(tot.v) }}</b><em v-if="tot.c"><strong :class="tot.gain >= 0 ? 'up' : 'dn'">{{ tot.gain >= 0 ? '+' : '' }}{{ usd(tot.gain) }}</strong> on cost {{ usd(tot.c) }} ({{ tot.gain >= 0 ? '+' : '' }}{{ (tot.gain / tot.c * 100).toFixed(1) }}%)</em>
          <div class="mbar"><i v-for="[k, x] in byMetal" :key="k" :style="{ width: (tot.v ? x.v / tot.v * 100 : 0) + '%', background: COL[k] ?? '#8b8f96' }" /></div></div>
        <div v-for="[k, x] in byMetal.slice(0, 3)" :key="k"><span>{{ LABEL[k] ?? k }}</span><b>{{ ozs(x.oz) }} oz</b><em>{{ usd(x.v) }} · {{ !tot.v ? 0 : x.v / tot.v < 0.01 && x.v > 0 ? '<1' : Math.round(x.v / tot.v * 100) }}%</em></div>
      </div>
      <div class="mg">
        <section class="mlist">
          <div class="mlh"><h3>Holdings</h3><span class="ma"><select v-model="by" aria-label="Group by"><option value="owner">By owner</option><option value="metal">By metal</option><option value="vault">By vault</option></select><button v-if="canEdit" class="btn sm" type="button" @click="emit('add')">Add metal</button></span></div>
          <div class="mhd"><span /><span>Item</span><span>Weight</span><span>Dealer · storage</span><span class="n">Cost</span><span class="n">Value</span></div>
          <template v-for="g in groups" :key="g.k">
            <div class="mgrp"><b>{{ g.k }}</b><span>{{ usd(g.v) }} · {{ g.list.length }} holding{{ g.list.length === 1 ? '' : 's' }}</span></div>
            <div v-for="m in g.list" :key="m.id" class="mit" :class="{ ck: canEdit }" @click="canEdit && emit('edit', m)">
              <span class="coin" :class="metalOf(m)">{{ SYM[metalOf(m)] ?? '·' }}</span>
              <div class="mx"><b>{{ m.name }}</b><small>{{ m.meta?.quantity ? m.meta.quantity + ' piece' + (Number(m.meta.quantity) === 1 ? '' : 's') + ' · ' : '' }}{{ m.meta?.valuation === 'spot' ? 'valued at spot' : 'valued from statement' }}<template v-if="by !== 'owner' && m.client"> · {{ m.client }}</template></small></div>
              <div><b>{{ m.meta?.ounces != null ? ozs(oz(m)) : '—' }}</b><small>oz</small></div>
              <div class="mx"><span class="dl">{{ [m.meta?.dealer ?? m.platform, m.meta?.vault].filter(Boolean).join(' · ') || '—' }}</span><small>{{ m.meta?.certificate ? 'Cert. ' + m.meta.certificate : 'No certificate' }}</small></div>
              <div class="n"><b>{{ m.cost != null ? usd(m.cost) : '—' }}</b><small>cost</small></div>
              <div class="n"><b>{{ m.current_value != null ? usd(m.current_value) : '—' }}</b>
                <small v-if="m.cost != null && m.current_value != null && m.cost > 0" :class="m.current_value >= m.cost ? 'up' : 'dn'">{{ m.current_value >= m.cost ? '+' : '' }}{{ usd(m.current_value - m.cost) }} ({{ m.current_value >= m.cost ? '+' : '' }}{{ ((m.current_value - m.cost) / m.cost * 100).toFixed(1) }}%)</small>
                <small :class="{ old: stale(m) }">{{ m.meta?.valuation === 'spot' ? 'At spot' : 'Statement' }}{{ m.as_of ? ' · ' + day(m.as_of) : '' }}</small></div>
            </div>
          </template>
        </section>
        <aside class="mside">
          <section class="mbox"><h3>Spot prices</h3><p>US$ per troy ounce · {{ hand ? 'set by hand' : 'live from the market feed' }}</p>
            <div v-for="s in spots" :key="s.k" class="msp"><span class="coin" :class="s.k">{{ SYM[s.k] }}</span><div><b>{{ LABEL[s.k] }}</b><small v-if="!hand && s.m?.day_change_pct != null" :class="s.m.day_change_pct >= 0 ? 'up' : 'dn'">{{ s.m.day_change_pct >= 0 ? '▲' : '▼' }} {{ Math.abs(s.m.day_change_pct).toFixed(2) }}% today</small></div>
              <input v-if="hand" v-model.number="sp[s.k]" type="number" min="0" step="0.01" class="hin" :aria-label="LABEL[s.k] + ' price'"><span v-else class="pv">{{ sp[s.k] != null ? '$' + Number(sp[s.k]).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—' }}<small> /oz</small></span></div>
            <div class="mrv"><span>{{ msg || (spotAsOf ? 'Last revalued ' + day(spotAsOf) : 'Not revalued yet') }}</span><button v-if="canEdit" class="btn secondary sm" type="button" :disabled="busy || (!sp.gold && !sp.silver)" @click="revalue">{{ busy ? 'Revaluing…' : 'Revalue now' }}</button></div>
            <p v-if="canEdit" class="mfn"><button class="lk" type="button" @click="hand = !hand">{{ hand ? 'Use live prices' : 'Set prices by hand' }}</button> when a dealer quote differs. Platinum and other metals are valued from their statement.</p></section>
          <section class="mbox"><h3>Where it's stored</h3><p>Ounces by vault</p>
            <div v-for="[k, x] in vaults" :key="k" class="msp v"><div><b>{{ k }}</b><small>{{ [...x.dealers].join(', ') }}{{ x.dealers.size ? ' · ' : '' }}{{ x.n }} holding{{ x.n === 1 ? '' : 's' }}{{ x.home ? ' · check insurance' : '' }}</small></div><span class="pv" :class="{ old: x.home }">{{ ozs(x.oz) }} oz</span></div></section>
        </aside>
      </div>
    </template>
  </div>
</template>
<style scoped>
.wmm { display: flex; flex-direction: column; gap: 16px; }
.msum { display: grid; grid-template-columns: 1.4fr repeat(3, minmax(0, 1fr)); background: #fff; border: 1px solid var(--c-rule); }
.msum > div { padding: 18px 22px; display: flex; flex-direction: column; gap: 2px; min-width: 0; } .msum > div + div { border-left: 1px solid var(--c-rule); }
.msum span { font-size: 12px; color: var(--c-muted); } .msum b { font-size: 24px; font-weight: 600; line-height: 30px; font-variant-numeric: tabular-nums; } .msum em { font-style: normal; font-size: 12px; color: var(--c-muted); } .msum strong { font-weight: 600; }
.mbar { display: flex; height: 6px; margin-top: 10px; background: #eef1f4; } .mbar i { display: block; height: 100%; }
.up { color: #2e7d4f !important; } .dn { color: #b42318 !important; } .old { color: #a5620f !important; }
.mg { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 16px; align-items: start; }
.mlist, .mbox { background: #fff; border: 1px solid var(--c-rule); }
.mlh { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 22px; border-bottom: 1px solid var(--c-rule); } .mlh h3 { margin: 0; font-size: 15px; } .ma { display: flex; gap: 8px; align-items: center; } .ma select { font: inherit; font-size: 13px; padding: 6px 8px; border: 1px solid var(--c-rule-strong); background: #fff; }
.mhd, .mit { display: grid; grid-template-columns: 30px minmax(0, 1.6fr) 72px minmax(0, 1.3fr) 96px 132px; gap: 14px; align-items: center; padding: 0 22px; }
.mhd { padding-top: 8px; padding-bottom: 8px; font-size: 11px; color: var(--c-muted); text-transform: uppercase; letter-spacing: .05em; border-bottom: 1px solid var(--c-rule); }
.mgrp { display: flex; justify-content: space-between; gap: 12px; padding: 9px 22px; background: #fafaf8; border-bottom: 1px solid var(--c-rule); font-size: 12.5px; } .mgrp span { color: var(--c-muted); }
.mit { padding-top: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--c-rule); } .mit:last-child { border-bottom: 0; } .mit.ck { cursor: pointer; } .mit.ck:hover { background: #fafaf8; }
.mit b { font-size: 13.5px; font-variant-numeric: tabular-nums; } .mit small { display: block; font-size: 11.5px; color: var(--c-muted); } .mx { min-width: 0; } .dl { font-size: 13px; } .n { text-align: right; }
.coin { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; font-weight: 700; flex: none; color: #5a4410; background: linear-gradient(135deg, #f3dc8f, #c9a23a); }
.coin.silver { color: #3b4148; background: linear-gradient(135deg, #f1f2f4, #b9bec5); } .coin.platinum, .coin.palladium { color: #2b3138; background: linear-gradient(135deg, #dfe3e8, #8e959e); }
.mside { display: flex; flex-direction: column; gap: 16px; } .mbox { padding: 18px 22px; } .mbox h3 { margin: 0; font-size: 15px; } .mbox > p { margin: 2px 0 8px; font-size: 12px; color: var(--c-muted); }
.msp { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 10px 0; border-top: 1px solid var(--c-rule); } .mbox > p + .msp { border-top: 0; } .msp.v { grid-template-columns: minmax(0, 1fr) auto; }
.msp b { font-size: 14px; } .msp small { display: block; font-size: 11.5px; color: var(--c-muted); } .pv { font-size: 15px; font-weight: 600; text-align: right; font-variant-numeric: tabular-nums; } .pv small { display: inline; font-weight: 400; }
.hin { width: 110px; font: inherit; font-size: 14px; padding: 6px 8px; border: 1px solid var(--c-rule-strong); text-align: right; }
.mrv { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 6px; padding-top: 12px; border-top: 1px solid var(--c-rule); font-size: 12px; color: var(--c-muted); }
.mfn { margin: 10px 0 0; font-size: 12px; color: var(--c-muted); } .lk { background: none; border: 0; padding: 0; color: var(--c-blue-deep); font: inherit; cursor: pointer; }
@media (max-width: 1000px) { .mg { grid-template-columns: 1fr; } .msum { grid-template-columns: 1fr 1fr; } .msum > div:nth-child(3) { border-left: 0; } .mhd { display: none; } .mit { grid-template-columns: 30px minmax(0, 1fr) auto; } .mit > :nth-child(3), .mit > :nth-child(4), .mit > :nth-child(5) { display: none; } }
</style>
