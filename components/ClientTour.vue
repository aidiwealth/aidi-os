<script setup lang="ts">
// A short guided tour of the client portal: each step lights up one part of the page with a note beside it.
// It starts by itself on a client's first visit and can be replayed from their Overview.
const props = defineProps<{ ai?: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()
// Each step lights up one thing on the Overview or in the menu (marked with data-tour); a step whose part isn't on
// the page (no setup left, no Aidi AI) is skipped.
const ALL = computed(() => [
  { k: 'summary', t: 'Your numbers at a glance', d: 'Net worth, what you have invested and your cash, in US dollars. It updates as your accounts do.' },
  { k: 'setup', t: 'Finish setting up', d: 'What is left to do, in order. Each step opens where it is done, and it disappears once you are finished.' },
  { k: 'risk', t: 'Your risk level', d: 'How you like to invest. Your plan, calculator and recommendations are all built on it.' },
  { k: 'nav-plan', t: 'Financial plan', d: 'Tell us your goals once. We turn them into a plan you can download and share.' },
  { k: 'nav-holdings', t: 'Holdings', d: 'Every investment you own in one list, including ones at Schwab or Robinhood. Tap a stock to see its price and how you are doing.' },
  { k: 'nav-accounts', t: 'Accounts', d: 'Your banks, your Aidi investing account, accounts elsewhere and stablecoins, each in its own tab.' },
  { k: 'nav-docs', t: 'Documents', d: 'Agreements to sign, your statements and tax forms, all in one place.' },
  ...(props.ai ? [{ k: 'ai', t: 'Ask Aidi', d: 'Questions about your own account, answered any time. It only sees your account.' }] : [])
])
const visible = (el: Element) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth && cs.visibility !== 'hidden' && cs.display !== 'none' }
const find = (k: string) => [...document.querySelectorAll('[data-tour="' + k + '"]')].find(visible) as HTMLElement | undefined
const STEPS = ref<{ k: string; t: string; d: string }[]>([])
const i = ref(0)
const box = ref<{ l: number; t: number; w: number; h: number } | null>(null)
const tip = ref<{ l: number; t: number }>({ l: 0, t: 0 })
const W = 330, TH = 210
// The app is shown slightly zoomed out (html { zoom }); page measurements come back zoomed, so they are scaled back
// to the units this overlay is positioned in.
const zoom = () => Number.parseFloat(getComputedStyle(document.documentElement).zoom || '1') || 1
function measure() {
  const el = find(STEPS.value[i.value]?.k ?? '')
  const z = zoom(), raw = el?.getBoundingClientRect()
  const r = raw ? { left: raw.left / z, top: raw.top / z, right: raw.right / z, bottom: raw.bottom / z, width: raw.width / z, height: raw.height / z } : null
  if (!r) { box.value = null; tip.value = { l: Math.max(12, window.innerWidth / z / 2 - W / 2), t: Math.max(12, window.innerHeight / z / 2 - TH / 2) }; return }
  const pad = 6, vw = window.innerWidth / z, vh = window.innerHeight / z
  box.value = { l: r.left - pad, t: r.top - pad, w: r.width + pad * 2, h: Math.min(r.height + pad * 2, vh - 24) }
  // Beside it when there is room (menu items), else below, else above; always inside the window.
  let l: number, t: number
  if (r.right + 16 + W < vw && r.width < vw * 0.4) { l = r.right + 16; t = r.top }
  else if (r.bottom + 16 + TH < vh) { l = r.left; t = r.bottom + 16 }
  else { l = r.left; t = r.top - TH - 16 }
  tip.value = { l: Math.min(Math.max(12, l), vw - W - 12), t: Math.min(Math.max(12, t), vh - TH - 12) }
}
// Bring the part into view first, then measure once scrolling has settled.
function place() {
  const el = find(STEPS.value[i.value]?.k ?? '')
  if (el) { const r = el.getBoundingClientRect(); if (r.top < 60 || r.bottom > window.innerHeight - 40) el.scrollIntoView({ block: r.height > window.innerHeight * 0.6 ? 'start' : 'center' }) }
  measure(); setTimeout(measure, 350)
}
const end = () => { try { localStorage.setItem('wm_tour_done', '1') } catch { /* private mode */ } emit('close') }
const step = (d: number) => { const n = i.value + d; if (n >= STEPS.value.length) return end(); if (n >= 0) { i.value = n; nextTick(place) } }
const key = (e: KeyboardEvent) => { if (e.key === 'Escape') end(); else if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1) }
onMounted(() => { window.scrollTo({ top: 0 }); STEPS.value = ALL.value.filter((x) => find(x.k)); if (!STEPS.value.length) return end(); nextTick(place); window.addEventListener('resize', measure); window.addEventListener('scroll', measure, true); window.addEventListener('keydown', key) })
onBeforeUnmount(() => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); window.removeEventListener('keydown', key) })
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
.tr { position: fixed; inset: 0; z-index: 10000; }
.dim { position: fixed; inset: 0; background: rgba(12,26,46,.55); }
.spot { position: fixed; box-shadow: 0 0 0 9999px rgba(12,26,46,.55); outline: 2px solid #fff; transition: all .2s; pointer-events: none; }
.tip { position: fixed; width: 330px; max-width: calc(100vw - 24px); background: #fff; padding: 16px 18px; box-shadow: 0 12px 32px rgba(0,0,0,.22); }
.n { font-size: 12px; color: var(--c-muted); } .tip b { display: block; font-size: 15px; margin: 2px 0 4px; } .tip p { margin: 0; font-size: 13px; line-height: 1.5; color: var(--c-ink-soft); }
.ft { display: flex; justify-content: space-between; align-items: center; margin-top: 14px; gap: 10px; } .bt { display: flex; gap: 8px; }
.dots { display: flex; gap: 5px; } .dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--c-rule-strong); } .dots i.on { background: var(--c-blue-deep); }
.sk { background: none; border: 0; padding: 0; margin-top: 10px; color: var(--c-muted); font: inherit; font-size: 12.5px; cursor: pointer; }
</style>
