<script setup lang="ts">
// Staff, on a wealth client page: a Finvry company's money account — approve it (after the business check), pause or close.
const props = defineProps<{ id: string; status: string; country: string }>()
const emit = defineEmits<{ (e: 'changed'): void }>()
const busy = ref(''), msg = ref('')
async function act(action: 'approve' | 'pause' | 'close') {
  if (action !== 'approve' && !await askConfirm(action === 'close' ? 'Close this money account? Its monthly add-on stops.' : 'Pause this money account? The company cannot move money until you approve it again.')) return
  busy.value = action; msg.value = ''
  try { await $fetch('/api/wm/clients/' + props.id + '/money', { method: 'POST', body: { action } }); emit('changed') } catch (e) { msg.value = (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.' } finally { busy.value = '' }
}
const LABEL: Record<string, string> = { onboarding: 'Waiting for your approval', active: 'Open', paused: 'Paused', closed: 'Closed', prospect: 'Waiting for your approval' }
</script>
<template>
  <section class="card ma">
    <div><b>Finvry money account</b><p class="mut sm">{{ LABEL[status] ?? status }} · {{ country === 'NG' ? 'Naira and stablecoins through Busha' : 'US dollars through Bridge' }}. {{ status === 'active' ? 'They can add, convert, send and use treasury.' : 'Approve once the business check (Bridge in the US, your own check in Nigeria) is done.' }}</p></div>
    <div class="ac">
      <button v-if="status !== 'active' && status !== 'closed'" class="btn sm" type="button" :disabled="!!busy" @click="act('approve')">{{ busy === 'approve' ? 'Approving…' : 'Approve' }}</button>
      <button v-if="status === 'active'" class="btn sm secondary" type="button" :disabled="!!busy" @click="act('pause')">Pause</button>
      <button v-if="status !== 'closed'" class="lk red" type="button" :disabled="!!busy" @click="act('close')">Close</button>
    </div>
    <p v-if="msg" class="error">{{ msg }}</p>
  </section>
</template>
<style scoped>
.ma { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; } .ma b { font-size: 14px; } .sm { font-size: 12.5px; margin: 3px 0 0; }
.ac { display: flex; gap: 10px; align-items: center; } .lk { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; cursor: pointer; } .lk.red { color: var(--c-danger, #b42318); }
</style>
