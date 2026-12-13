<script setup lang="ts">
// A short guided tour of the client portal: each step lights up one part of the page with a note beside it.
// It starts by itself on a client's first visit and can be replayed from their Overview.
const props = defineProps<{ ai?: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const STEPS = computed(() => [
  { sel: 'a.sb-link[href="/w"]', t: 'Overview', d: 'Your home: what is left to set up, your net worth and your latest activity.' },
  { sel: 'a.sb-link[href="/w?t=plan"]', t: 'Financial plan', d: 'Tell us your goals once. We turn them into a plan you can download and share.' },
  { sel: 'a.sb-link[href="/w?t=holdings"]', t: 'Holdings', d: 'Every investment you own in one list, including ones at Schwab or Robinhood. Tap a stock to see its price and how you are doing.' },
  { sel: 'a.sb-link[href="/w?t=accounts"]', t: 'Accounts', d: 'Your banks, your Aidi investing account, accounts elsewhere and stablecoins, each in its own tab.' },
  { sel: 'a.sb-link[href="/w?t=docs"]', t: 'Documents', d: 'Agreements to sign, your statements and tax forms, all in one place.' },
  ...(props.ai ? [{ sel: '.fab', t: 'Ask Aidi', d: 'Questions about your own account, answered any time. It only sees your account.' }] : [])
])
const i = ref(0)
const box = ref<{ l: number; t: number; w: number; h: number } | null>(null)
const tip = ref<{ l: number; t: number }>({ l: 0, t: 0 })
function place() {
  const el = document.querySelector(STEPS.value[i.value]?.sel ?? '') as HTMLElement | null
  const r = el?.getBoundingClientRect()
  if (!r || !r.width || !r.height) { box.value = null; tip.value = { l: Math.max(16, window.innerWidth / 2 - 170), t: Math.max(16, window.innerHeight / 2 - 110) }; return }
  box.value = { l: r.left - 4, t: r.top - 4, w: r.width + 8, h: r.height + 8 }
  const W = 330, right = r.right + 16 + W < window.innerWidth
  tip.value = right ? { l: r.right + 16, t: Math.min(Math.max(12, r.top - 8), window.innerHeight - 220) } : { l: Math.max(12, Math.min(r.left, window.innerWidth - W - 12)), t: Math.max(12, r.top - 200) }
}
const end = () => { try { localStorage.setItem('wm_tour_done', '1') } catch { /* private mode */ } emit('close') }
const step = (d: number) => { const n = i.value + d; if (n >= STEPS.value.length) return end(); if (n >= 0) { i.value = n; nextTick(place) } }
const key = (e: KeyboardEvent) => { if (e.key === 'Escape') end(); else if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1) }
onMounted(() => { nextTick(place); window.addEventListener('resize', place); window.addEventListener('keydown', key) })
onBeforeUnmount(() => { window.removeEventListener('resize', place); window.removeEventListener('keydown', key) })
</script>
<template>
  <Teleport to="body">
    <div class="tr" role="dialog" aria-modal="true" :aria-label="'Tour: ' + STEPS[i]?.t">
      <div v-if="box" class="spot" :style="{ left: box.l + 'px', top: box.t + 'px', width: box.w + 'px', height: box.h + 'px' }" />
      <div v-else class="dim" />
      <div class="tip" :style="{ left: tip.l + 'px', top: tip.t + 'px' }">
        <span class="n">Step {{ i + 1 }} of {{ STEPS.length }}</span>
        <b>{{ STEPS[i]?.t }}</b><p>{{ STEPS[i]?.d }}</p>
        <div class="ft"><div class="dots"><i v-for="(s, j) in STEPS" :key="j" :class="{ on: j === i }" /></div>
          <div class="bt"><button v-if="i > 0" type="button" class="btn secondary sm" @click="step(-1)">Back</button><button type="button" class="btn sm" @click="step(1)">{{ i === STEPS.length - 1 ? 'Done' : 'Next' }}</button></div></div>
        <button type="button" class="sk" @click="end">Skip the tour</button>
      </div>
    </div>
  </Teleport>
</template>
<style scoped>
.tr { position: fixed; inset: 0; z-index: 2000; }
.dim { position: fixed; inset: 0; background: rgba(12,26,46,.55); }
.spot { position: fixed; box-shadow: 0 0 0 9999px rgba(12,26,46,.55); transition: all .2s; pointer-events: none; }
.tip { position: fixed; width: 330px; max-width: calc(100vw - 24px); background: #fff; padding: 16px 18px; box-shadow: 0 12px 32px rgba(0,0,0,.22); }
.n { font-size: 12px; color: var(--c-muted); } .tip b { display: block; font-size: 15px; margin: 2px 0 4px; } .tip p { margin: 0; font-size: 13px; line-height: 1.5; color: var(--c-ink-soft); }
.ft { display: flex; justify-content: space-between; align-items: center; margin-top: 14px; gap: 10px; } .bt { display: flex; gap: 8px; }
.dots { display: flex; gap: 5px; } .dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--c-rule-strong); } .dots i.on { background: var(--c-blue-deep); }
.sk { background: none; border: 0; padding: 0; margin-top: 10px; color: var(--c-muted); font: inherit; font-size: 12.5px; cursor: pointer; }
</style>
