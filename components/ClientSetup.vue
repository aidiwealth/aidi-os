<script setup lang="ts">
// A new client's Overview: the setup checklist (each step opens where it is done) and the tour.
const props = defineProps<{ steps: { k: string; t: string; done: boolean }[]; name?: string | null; preview?: boolean }>()
const emit = defineEmits<{ (e: 'tour'): void }>()
const SUB: Record<string, [string, string, string]> = {
  account: ['', '', ''],
  identity: ['A quick check we have to do before money can move.', '3 min', 'Verify'],
  risk: ['Six short questions set your risk level. Everything else is built on it.', '2 min', 'Start'],
  sign: ['Read and sign online. A copy goes to Documents.', '3 min', 'Open'],
  bank: ['So your cash shows here and you can fund your account.', '2 min', 'Link'],
  elsewhere: ['Connect Schwab, Fidelity, Robinhood and others, or add them by hand.', '3 min', 'Connect'],
  goals: ['Income, spending and what you\'re saving for. We turn it into your financial plan.', '5 min', 'Start']
}
const done = computed(() => props.steps.filter((s) => s.done).length)
const next = computed(() => props.steps.find((s) => !s.done)?.k)
const first = computed(() => String(props.name ?? '').trim().split(/\s+/)[0] || '')
function go(k: string) {
  if (props.preview) return
  const acc = (t: string) => { try { localStorage.setItem('wm_acc_tab', t) } catch { /* private mode */ } void navigateTo({ path: '/w', query: { t: 'accounts' } }) }
  if (k === 'risk') { document.querySelector('.rk')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return }
  if (k === 'identity') void navigateTo({ path: '/w', query: { t: 'identity' } })
  else if (k === 'sign') void navigateTo({ path: '/w', query: { t: 'docs' } })
  else if (k === 'bank') acc('bnk')
  else if (k === 'elsewhere') acc('els')
  else if (k === 'goals') void navigateTo({ path: '/w', query: { t: 'plan' } })
}
</script>
<template>
  <div class="card cst">
    <div class="hd">
      <div><h3>{{ preview ? 'Their setup' : 'Welcome' + (first ? ', ' + first : '') }}</h3><p class="mut">{{ preview ? 'What this client still has to do. They see it on their Overview until it is finished.' : 'Let\'s get your wealth account ready. It takes about 15 minutes, and you can stop and come back any time.' }}</p></div>
      <button type="button" class="btn secondary sm tr" :disabled="preview" @click="emit('tour')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7l8 5-8 5z" fill="currentColor" /></svg>Take the tour</button>
    </div>
    <div class="pg"><div class="pr"><i :style="{ width: (steps.length ? (done / steps.length) * 100 : 0) + '%' }" /></div><span class="mut">{{ done }} of {{ steps.length }} done</span></div>
    <div v-for="s in steps" :key="s.k" class="td" :class="{ ok: s.done, nx: s.k === next }">
      <span class="cb"><svg v-if="s.done" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
      <div class="tx"><b>{{ s.t }}<em v-if="!s.done && SUB[s.k]?.[1]" class="tm">{{ SUB[s.k][1] }}</em></b><span v-if="!s.done && SUB[s.k]?.[0]">{{ SUB[s.k][0] }}</span></div>
      <template v-if="!s.done && SUB[s.k]?.[2]">
        <button v-if="s.k === next" type="button" class="btn sm go" :disabled="preview" @click="go(s.k)">{{ SUB[s.k][2] }}</button>
        <button v-else type="button" class="lk go" :disabled="preview" @click="go(s.k)">{{ SUB[s.k][2] }} →</button>
      </template>
    </div>
  </div>
</template>
<style scoped>
.hd { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
.hd h3 { margin: 0; font-size: 17px; } .hd p { margin: 4px 0 0; font-size: 13px; }
.tr { display: inline-flex; align-items: center; gap: 6px; } .tr svg { width: 14px; height: 14px; color: var(--c-blue-deep); }
.pg { display: flex; align-items: center; gap: 12px; margin: 14px 0 6px; font-size: 12.5px; } .pr { flex: 1; height: 6px; background: #eef1f4; } .pr i { display: block; height: 100%; background: var(--c-blue-deep); transition: width .3s; }
.td { display: flex; gap: 14px; align-items: flex-start; padding: 14px 0; border-top: 1px solid var(--c-rule); }
.td.nx { background: #f7f9fb; margin: 0 -22px; padding: 14px 22px; }
.cb { width: 22px; height: 22px; border-radius: 50%; border: 1.5px solid var(--c-rule-strong); flex: none; display: grid; place-items: center; margin-top: 1px; }
.cb svg { width: 13px; height: 13px; } .td.ok .cb { background: #2e7d4f; border-color: #2e7d4f; color: #fff; }
.tx { flex: 1; min-width: 0; } .tx b { display: block; font-size: 14px; font-weight: 600; } .tx span { display: block; font-size: 12.5px; color: var(--c-muted); margin-top: 2px; }
.td.ok .tx b { color: var(--c-muted); text-decoration: line-through; font-weight: 500; }
.tm { font-style: normal; font-size: 11px; color: var(--c-muted); border: 1px solid var(--c-rule); padding: 1px 6px; margin-left: 8px; font-weight: 500; }
.go { flex: none; } .lk { background: none; border: 0; color: var(--c-blue-deep); font: inherit; font-size: 13px; cursor: pointer; padding: 4px 0; }
button:disabled { cursor: default; opacity: .6; }
</style>
