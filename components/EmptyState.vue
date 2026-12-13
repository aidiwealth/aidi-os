<script setup lang="ts">
// A calm empty state: a soft icon in a circle, a title, a line of guidance and optional actions. As a card (a whole
// page or section with nothing yet) faint placeholder rows sit behind it, hinting at what will fill the space; `ways`
// adds a row of starting points (each a title and a line, opening a page or calling back).
const props = withDefaults(defineProps<{ icon?: string; title: string; text?: string; card?: boolean; compact?: boolean; ghost?: boolean; ways?: { title: string; text?: string; to?: string }[] }>(), { icon: 'empty', text: '', card: false, compact: false, ghost: true, ways: () => [] })
const emit = defineEmits<{ way: [i: number] }>()
const showGhost = computed(() => props.card && !props.compact && props.ghost)
</script>
<template>
  <div class="es" :class="{ card, compact, gh: showGhost }">
    <div v-if="showGhost" class="ghost" aria-hidden="true"><div v-for="i in 8" :key="i" class="gl"><i class="t" /><i class="a" /><i class="b" /><i class="c" /></div></div>
    <div class="in">
      <span class="ic"><AppIcon :name="icon" /></span><b>{{ title }}</b><p v-if="text">{{ text }}</p>
      <div v-if="ways.length" class="ways"><component :is="w.to ? 'NuxtLink' : 'button'" v-for="(w, i) in ways" :key="w.title" :to="w.to" :type="w.to ? undefined : 'button'" class="way" @click="!w.to && emit('way', i)"><b>{{ w.title }}</b><span v-if="w.text">{{ w.text }}</span></component></div>
      <div v-if="$slots.default" class="ac"><slot /></div>
    </div>
  </div>
</template>
<style scoped>
.es { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 48px 24px; position: relative; overflow: hidden; } .es.card { background: #fff; border: 1px solid var(--c-rule); } .es.gh { min-height: 380px; justify-content: center; }
.in { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; max-width: 640px; width: 100%; }
.ghost { position: absolute; inset: 0; padding: 30px 36px; display: flex; flex-direction: column; justify-content: space-between; pointer-events: none;
  -webkit-mask-image: radial-gradient(ellipse 55% 60% at center, transparent 40%, #000 100%); mask-image: radial-gradient(ellipse 55% 60% at center, transparent 40%, #000 100%); }
.gl { display: grid; grid-template-columns: 46px 2.4fr 1fr 1fr; gap: 24px; align-items: center; } .gl i { display: block; height: 10px; background: var(--c-paper-2); } .gl .t { background: #dfe8f1; } .gl .a { width: 70%; } .gl .b, .gl .c { justify-self: end; width: 60%; }
.ic { width: 64px; height: 64px; border-radius: 50%; background: var(--c-signal-soft); color: var(--c-blue-deep); display: grid; place-items: center; margin-bottom: 10px; opacity: .9; } .ic :deep(svg) { width: 28px; height: 28px; }
.in > b { font-family: var(--font-heading); font-weight: 500; font-size: 22px; color: var(--c-ink); } p { color: var(--c-ink-soft); font-size: 14px; max-width: 480px; margin: 2px 0 0; line-height: 1.55; }
.ways { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-top: 16px; width: 100%; }
.way { background: #fff; border: 1px solid var(--c-rule-strong); padding: 14px; text-align: left; font: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 4px; text-decoration: none; color: var(--c-ink); } .way:hover { background: #fafaf8; }
.way b { font-size: 14px; font-weight: 600; } .way span { font-size: 12.5px; color: var(--c-muted); line-height: 1.4; }
.ac { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; justify-content: center; } .ac :deep(a) { text-decoration: none; }
.compact { padding: 22px 16px; } .compact .in { gap: 4px; } .compact .ic { width: 44px; height: 44px; margin-bottom: 6px; } .compact .ic :deep(svg) { width: 20px; height: 20px; } .compact .in > b { font-size: 15px; font-weight: 600; font-family: var(--font-body); } .compact p { font-size: 13px; }
@media (max-width: 760px) { .ghost { display: none; } .es.gh { min-height: 0; } }
</style>
