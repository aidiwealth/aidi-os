<script setup lang="ts">
// Staff, on a wealth client page: a company's Aidi Money account — approve it (after the business check), pause or
// close it. Internal test accounts only: switches that differ from the country's settings, for testing.
const props = defineProps<{ id: string; status: string; country: string; isTest?: boolean; isAdmin?: boolean; flags?: Record<string, boolean> | null; defaults?: Record<string, boolean> | null }>()
const emit = defineEmits<{ (e: 'changed'): void }>()
const busy = ref(''), msg = ref('')
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Could not do that.'
async function act(action: 'approve' | 'pause' | 'close') {
  if (action !== 'approve' && !await askConfirm(action === 'close' ? 'Close this money account? Its monthly add-on stops.' : 'Pause this money account? The company cannot move money until you approve it again.')) return
  busy.value = action; msg.value = ''
  try { await $fetch('/api/wm/clients/' + props.id + '/money', { method: 'POST', body: { action } }); emit('changed') } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
const LABEL: Record<string, string> = { onboarding: 'Waiting for your approval', active: 'Open', paused: 'Paused', closed: 'Closed' }
async function setTest(on: boolean) {
  if (on && !await askConfirm('Mark this as an internal test account? Its switches can then differ from the country\'s settings. Never use this for a real customer.')) return
  busy.value = 'test'; msg.value = ''
  try { await $fetch('/api/wm/clients/' + props.id + '/money', { method: 'POST', body: { action: 'test', on } }); emit('changed') } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
const FLAGS: [string, string, 'US' | 'NG' | 'both'][] = [['usd_account', 'USD account and payouts', 'US'], ['ng_company_track', 'Nigerian company track', 'NG'], ['naira_conversion', 'Naira conversion', 'NG'], ['usdt_balances', 'USDT balances', 'both'], ['treasury', 'Fixed-rate treasury', 'both'], ['rate_display', 'Rate display', 'both'], ['wealth_invite', 'Wealth invitation', 'both']]
const shown = computed(() => FLAGS.filter(([, , w]) => w === 'both' || w === props.country))
const val = (k: string) => { const v = props.flags?.[k]; return v === true ? 'on' : v === false ? 'off' : 'default' }
async function setFlag(k: string, v: string) {
  busy.value = k; msg.value = ''
  try { await $fetch('/api/wm/clients/' + props.id + '/money', { method: 'POST', body: { action: 'flags', flags: { [k]: v === 'default' ? null : v === 'on' } } }); emit('changed') } catch (e) { msg.value = err(e) } finally { busy.value = '' }
}
</script>
<template>
  <section class="card ma">
    <div class="top">
      <div><b>Aidi Money</b><p class="mut sm">{{ LABEL[status] ?? status }} · {{ country === 'NG' ? 'Naira and stablecoins, held by Aidi Technology Limited' : 'US dollars and USDC, held by Bridge in the company\'s name' }}. {{ status === 'active' ? 'They can add, convert, send and use treasury.' : 'Approve once the business check has passed.' }}</p></div>
      <div class="ac">
        <button v-if="status !== 'active' && status !== 'closed'" class="btn sm" type="button" :disabled="!!busy" @click="act('approve')">{{ busy === 'approve' ? 'Approving…' : 'Approve' }}</button>
        <button v-if="status === 'active'" class="btn sm secondary" type="button" :disabled="!!busy" @click="act('pause')">Pause</button>
        <button v-if="status !== 'closed'" class="lk red" type="button" :disabled="!!busy" @click="act('close')">Close</button>
      </div>
    </div>
    <div v-if="isAdmin" class="tst"><label><input type="checkbox" :checked="isTest" :disabled="!!busy" @change="setTest(($event.target as HTMLInputElement).checked)"> Internal test account</label><span class="mut sm">Only test accounts can have their own switches.</span></div>
    <details v-if="isTest" class="pf" open>
      <summary>Test switches for this account</summary>
      <p class="mut sm">Default follows Wealth → Settings. On or Off applies to this test account only.</p>
      <div v-for="[k, t] in shown" :key="k" class="fr"><span>{{ t }}</span>
        <select :value="val(k)" :disabled="!!busy" :aria-label="t" @change="setFlag(k, ($event.target as HTMLSelectElement).value)"><option value="default">Default ({{ defaults?.[k] ? 'on' : 'off' }})</option><option value="on">On</option><option value="off">Off</option></select></div>
    </details>
    <p v-if="msg" class="error">{{ msg }}</p>
  </section>
</template>
<style scoped>
.ma { display: flex; flex-direction: column; gap: 12px; } .top { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; } .top b { font-size: 14px; } .sm { font-size: 12.5px; margin: 3px 0 0; }
.ac { display: flex; gap: 10px; align-items: center; } .lk { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; cursor: pointer; } .lk.red { color: var(--c-danger, #b42318); }
.pf { border-top: 1px solid var(--c-rule); padding-top: 10px; } .pf summary { cursor: pointer; font-size: 13px; font-weight: 600; } .pf > p { margin: 4px 0 8px; }
.tst { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; border-top: 1px solid var(--c-rule); padding-top: 10px; font-size: 13px; } .tst label { display: flex; align-items: center; gap: 6px; font-weight: 600; } .tst .sm { margin: 0; }
.fr { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 7px 0; border-top: 1px solid var(--c-rule); font-size: 13px; } .fr select { font: inherit; font-size: 12.5px; padding: 4px 6px; border: 1px solid var(--c-rule-strong); background: #fff; min-width: 150px; }
</style>
