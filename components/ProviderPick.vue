<script setup lang="ts">
// Staff, on a client's page: which money provider serves this client — their country's default, or the backup an
// admin moved them to. Money already at a provider stays there; the client moves it from their own screen.
// kind 'usd': who pays a Nigerian client's US banks in dollars (Bridge by default, Juicyway as backup).
const props = defineProps<{ id: string; country: 'US' | 'NG'; override: string | null; defaults: { US: string; NG: string }; isAdmin: boolean; bare?: boolean; kind?: 'money' | 'usd' }>()
const emit = defineEmits<{ changed: [] }>()
const NAME: Record<string, string> = { bitgo: 'BitGo', bridge: 'Bridge', busha: 'Busha', nomba: 'Nomba', juicyway: 'Juicyway' }
const opts = computed(() => (props.kind === 'usd' ? ['bridge', 'juicyway'] : props.country === 'US' ? ['bitgo', 'bridge'] : ['busha', 'nomba']))
const def = computed(() => props.defaults[props.country])
const now = computed(() => props.override ?? def.value)
const busy = ref(false), msg = ref('')
async function set(v: string) {
  const to = v === def.value ? null : v
  if (!await askConfirm('Move this client to ' + NAME[v] + (to ? ' (the backup)' : ' (the default)') + '? New money goes there from now on. Money already at ' + NAME[now.value] + ' stays there until they move it.')) return
  busy.value = true; msg.value = ''
  try { await $fetch('/api/wm/clients/' + props.id + '/provider', { method: 'POST', body: { provider: to, kind: props.kind ?? 'money' } }); emit('changed') } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.' } finally { busy.value = false }
}
</script>
<template>
  <section :class="bare ? 'pp bare' : 'card pp'">
    <div><b v-if="!bare">Money provider</b><p class="mut sm">{{ NAME[now] }}{{ override ? ' · moved from the default (' + NAME[def] + ')' : ' · the default for ' + (country === 'US' ? 'US clients' : 'Nigerian clients') }}</p></div>
    <select v-if="isAdmin" :value="now" :disabled="busy" aria-label="Provider" @change="set(($event.target as HTMLSelectElement).value)"><option v-for="o in opts" :key="o" :value="o">{{ NAME[o] }}{{ o === def ? ' (default)' : ' (backup)' }}</option></select>
    <p v-if="msg" class="error">{{ msg }}</p>
  </section>
</template>
<style scoped>
.pp { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; } .pp b { font-size: 14px; } .sm { font-size: 12.5px; margin: 3px 0 0; }
.pp select { font: inherit; font-size: 13px; padding: 6px 8px; border: 1px solid var(--c-rule-strong); background: #fff; min-width: 180px; }
.bare { padding: 0; border: 0; justify-content: flex-start; gap: 16px; } .bare p { margin: 0; }
</style>
