<script setup lang="ts">
// The bear, base and bull values on one line with today's price marked, so it is clear at a glance where the price
// sits against the range of values. When the price is far outside the range (more than double the bull value or under
// half the bear value), the line is broken between them so the range stays readable instead of collapsing into a dot.
// The three values are listed under the line, never placed on it, so they cannot overlap, with one plain sentence on
// where today's price sits.
import { usd } from '~/shared/market-format'
const props = defineProps<{ bear: number | null; base: number | null; bull: number | null; price: number }>()
const vals = computed(() => [props.bear, props.base, props.bull].filter((x): x is number => x != null && Number.isFinite(x)))
const vlo = computed(() => Math.min(...vals.value)), vhi = computed(() => Math.max(...vals.value))
// 'above': price far above the range; 'below': far under it; null: all on one scale.
const brk = computed<'above' | 'below' | null>(() => (!vals.value.length || !(props.price > 0) ? null : props.price > vhi.value * 2 ? 'above' : props.price < vlo.value / 2 ? 'below' : null))
// Where the values sit on the line (percent), and where the price sits.
const span = computed(() => (brk.value === 'above' ? [4, 62] : brk.value === 'below' ? [38, 96] : [0, 100]))
const lo = computed(() => (brk.value ? vlo.value : Math.min(vlo.value, props.price)) * 0.94), hi = computed(() => (brk.value ? vhi.value : Math.max(vhi.value, props.price)) * 1.06)
const at = (v: number | null) => { if (v == null) return null; const [a, b] = span.value; return a! + ((v - lo.value) / (hi.value - lo.value || 1)) * (b! - a!) }
const px = computed(() => (brk.value === 'above' ? 94 : brk.value === 'below' ? 6 : at(props.price) ?? 50))
const gap = computed(() => (brk.value === 'above' ? 78 : brk.value === 'below' ? 22 : null))
// One plain sentence saying where the price sits against what it is worth.
const where = computed(() => {
  const p = props.price, lo = props.bear, mid = props.base, hi = props.bull
  if (!(p > 0) || lo == null || hi == null) return ''
  const range = 'Worth ' + usd(lo) + ' if things go badly and ' + usd(hi) + ' if they go well. '
  if (p > hi) return range + 'Today\'s price is above even the good case: the market expects more than we do.'
  if (p < lo) return range + 'Today\'s price is below even the bad case: cheap if our numbers are right.'
  if (mid != null && p > mid) return range + 'Today\'s price is above the most likely value, so less room for error.'
  return range + 'Today\'s price is below the most likely value.'
})
const anchor = (x: number) => (x < 15 ? 'translateX(0)' : x > 85 ? 'translateX(-100%)' : 'translateX(-50%)')
</script>
<template>
  <div class="fr" role="img" :aria-label="'Bear ' + usd(bear) + ', base ' + usd(base) + ', bull ' + usd(bull) + ', price ' + usd(price)">
    <div class="pl" :style="{ left: px + '%', transform: anchor(px) }">Price {{ usd(price) }}</div>
    <div class="ln">
      <span v-if="bear != null && bull != null" class="band" :style="{ left: at(bear) + '%', width: (at(bull)! - at(bear)!) + '%' }" />
      <i v-for="[k, v] in ([['bear', bear], ['base', base], ['bull', bull]] as const)" v-show="v != null" :key="k" class="mk" :class="k" :style="{ left: at(v) + '%' }" />
      <span v-if="gap != null" class="gap" :style="{ left: gap + '%' }" aria-hidden="true" />
      <i class="px" :style="{ left: px + '%' }" />
    </div>
    <div class="lg">
      <span v-for="[k, l, v] in ([['bear', 'If things go badly', bear], ['base', 'Most likely', base], ['bull', 'If things go well', bull]] as const)" v-show="v != null" :key="k"><i class="sw" :class="k" />{{ l }} <b>{{ usd(v) }}</b></span>
    </div>
    <p v-if="where" class="wh">{{ where }}</p>
  </div>
</template>
<style scoped>
.fr { position: relative; padding: 30px 0 0; }
.ln { position: relative; height: 6px; background: var(--c-paper-2); margin: 0 6px; }
.band { position: absolute; top: 0; bottom: 0; background: #d6e3ee; }
.mk { position: absolute; top: -4px; width: 2px; height: 14px; background: var(--c-blue-deep); transform: translateX(-1px); } .mk.base { width: 3px; background: var(--c-navy); }
.gap { position: absolute; top: -5px; width: 10px; height: 16px; transform: translateX(-5px) skewX(-18deg); background: #fff; border-left: 1.5px solid var(--c-muted); border-right: 1.5px solid var(--c-muted); }
.px { position: absolute; top: -9px; width: 0; height: 0; border-left: 6px solid transparent; border-right: 6px solid transparent; border-top: 8px solid var(--c-ink); transform: translateX(-6px); }
.pl { position: absolute; top: 0; font-size: 12px; font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; line-height: 1.2; }
.lg { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-top: 14px; font-size: 12.5px; color: var(--c-muted); font-variant-numeric: tabular-nums; }
.wh { margin: 10px 0 0; font-size: 13px; line-height: 1.5; color: var(--c-ink-soft); }
.lg b { color: var(--c-ink); font-weight: 600; } .sw { display: inline-block; width: 3px; height: 11px; margin-right: 6px; vertical-align: -1px; background: var(--c-blue-deep); } .sw.base { background: var(--c-navy); width: 4px; }
</style>
