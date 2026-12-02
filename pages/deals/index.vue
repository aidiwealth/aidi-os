<script setup lang="ts">
import type { DealRow } from '~/server/api/deals/index.get'
useHead({ title: 'Deals' })
const { data, error } = await useFetch<DealRow[]>('/api/deals')
const filter = ref<'open' | 'all'>('open')
const rows = computed(() => (data.value ?? []).filter((r) => filter.value === 'all' || ['new', 'screened', 'on_hold', 'advancing'].includes(r.status)))
const REC: Record<string, string> = { prioritise: 'Prioritise', review: 'Review', likely_pass: 'Likely pass' }
const STATUS: Record<string, string> = { new: 'New', screened: 'Screened', advancing: 'Advancing', on_hold: 'On hold', declined: 'Declined' }
const STAGE: Record<string, string> = { pre_seed: 'Pre-seed', seed: 'Seed', series_a: 'Series A', series_b: 'Series B', later: 'Later' }
const date = (s: string) => new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
</script>

<template>
  <section>
    <p class="label">Venture Capital</p>
    <div class="head">
      <h1>Pitches</h1>
      <div class="hr">
      <div class="tabs" role="tablist">
        <button :class="{ on: filter === 'open' }" @click="filter = 'open'">Open</button>
        <button :class="{ on: filter === 'all' }" @click="filter = 'all'">All</button>
      </div>
      <details class="dd"><summary class="btn secondary">Download</summary><div class="ddm"><a :href="'/api/deals/export?format=xlsx&filter=' + filter">Excel (.xlsx)</a><a :href="'/api/deals/export?format=csv&filter=' + filter">CSV</a><span>{{ filter === 'all' ? 'All pitches' : 'Open pitches' }} · with the latest AI screening</span></div></details>
      </div>
    </div>
    <p v-if="error" class="error" role="alert">Could not load deals: {{ error.message }}</p>
    <template v-else-if="!rows.length"><EmptyState card icon="pitches" title="No pitches yet" text="Founders' pitches arrive here from your public pitch form, screened by AI with a score and recommendation. Share the form link from Settings."><NuxtLink to="/settings" class="btn secondary">Get the pitch form link</NuxtLink><NuxtLink to="/pipeline" class="btn">Open pipeline</NuxtLink></EmptyState></template>
    <template v-else><div class="dk"><div class="k"><em>Pitches</em><b>{{ rows.length }}</b></div><div class="k"><em>Screened by AI</em><b>{{ rows.filter((r) => r.score !== null).length }}</b></div><div class="k"><em>AI says prioritise</em><b>{{ rows.filter((r) => r.recommendation === 'prioritise').length }}</b></div><div class="k"><em>Average score</em><b>{{ rows.some((r) => r.score !== null) ? Math.round(rows.filter((r) => r.score !== null).reduce((a, r) => a + (r.score ?? 0), 0) / rows.filter((r) => r.score !== null).length) : '—' }}</b></div></div>
    <div class="tw"><table class="table">
      <thead><tr><th>Received</th><th>Company</th><th>Stage</th><th>AI screening</th><th>Status</th></tr></thead>
      <tbody>
        <tr v-for="r in rows" :key="r.id">
          <td class="muted">{{ date(r.received_at) }}</td>
          <td><NuxtLink :to="'/deals/' + r.id" class="co">{{ r.company }}</NuxtLink><span class="one">{{ r.one_liner }}</span></td>
          <td>{{ STAGE[r.stage] ?? r.stage }}<span v-if="r.country" class="one">{{ r.country }}</span></td>
          <td><span v-if="r.score !== null" class="score" :data-rec="r.recommendation">{{ r.score }} · {{ REC[r.recommendation ?? ''] }}</span><span v-else class="muted">Not screened</span></td>
          <td>{{ STATUS[r.status] ?? r.status }}</td>
        </tr>
      </tbody>
    </table></div></template>
  </section>
</template>

<style scoped>
.head { display: flex; align-items: end; justify-content: space-between; gap: 16px; margin: 4px 0 24px; }
.tabs button { font: inherit; background: none; border: 0; border-bottom: 2px solid transparent; padding: 6px 2px; margin-left: 16px; cursor: pointer; color: var(--c-muted); }
.tabs button.on { color: var(--c-navy); border-bottom-color: var(--c-navy); }
.table { width: 100%; border-collapse: separate; border-spacing: 0; overflow: hidden; background: #fff; border: 1px solid var(--c-rule); border-radius: var(--radius); }
th { text-align: left; font-size: var(--type-label); letter-spacing: 0; color: var(--c-muted); font-weight: 500; padding: 12px 16px; border-bottom: 1px solid var(--c-rule); }
td { padding: 14px 16px; border-bottom: 1px solid var(--c-rule); vertical-align: top; }
.co { color: var(--c-navy); font-weight: 500; text-decoration: none; }
.one { display: block; color: var(--c-muted); font-size: 13px; margin-top: 2px; }
.muted { color: var(--c-muted); }
.score { font-weight: 500; }
.score[data-rec="prioritise"] { color: var(--c-ok); }
.score[data-rec="likely_pass"] { color: var(--c-muted); }
.empty { color: var(--c-muted); }
.error { color: var(--c-danger); }
.dk { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 16px 0; } .k { background: #fff; border: 1px solid var(--c-rule); padding: 14px 16px; display: flex; flex-direction: column; gap: 3px; } .k em { font-style: normal; font-size: 12.5px; color: var(--c-muted); } .k b { font-size: 24px; font-weight: 600; letter-spacing: -.02em; } .tw { background: #fff; border: 1px solid var(--c-rule); overflow-x: auto; } @media (max-width: 900px) { .dk { grid-template-columns: 1fr 1fr; } }
.dd { position: relative; } .dd summary { list-style: none; cursor: pointer; } .dd summary::-webkit-details-marker { display: none; } .ddm { position: absolute; right: 0; top: calc(100% + 4px); background: #fff; border: 1px solid var(--c-rule-strong); box-shadow: 0 12px 28px -12px rgba(12,26,46,.3); z-index: 5; min-width: 220px; display: flex; flex-direction: column; padding: 6px; } .ddm a { padding: 8px 10px; color: var(--c-ink); text-decoration: none; font-size: 13.5px; } .ddm a:hover { background: var(--c-paper-2); } .ddm span { padding: 6px 10px 4px; font-size: 12px; color: var(--c-muted); border-top: 1px solid var(--c-rule); margin-top: 4px; }
.ddm label { display: flex; gap: 8px; align-items: center; padding: 8px 10px 4px; font-size: 13px; border-top: 1px solid var(--c-rule); margin-top: 4px; }
.hr { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
</style>
