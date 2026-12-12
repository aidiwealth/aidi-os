<script setup lang="ts">
// Aidi OS dashboard: asks people without an authenticator app to add one. "Remind me later" hides it for three days
// in this browser; it comes back until two-step verification is on.
const KEY = 'mfa_nudge_until'
const open = ref(false)
onMounted(() => { let until = 0; try { until = Number(localStorage.getItem(KEY) || 0) } catch { /* storage off */ } if (Date.now() > until) setTimeout(() => { open.value = true }, 1200) })
function later() { open.value = false; try { localStorage.setItem(KEY, String(Date.now() + 3 * 86400000)) } catch { /* storage off */ } }
function go() { later(); void navigateTo('/account') }
</script>
<template>
  <AppModal :open="open" @close="later">
    <div class="nz">
      <span class="ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30"><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" /><path d="m9 12 2 2 4-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
      <h2>Add an authenticator app</h2>
      <p>Your Aidi account holds group finances, investor records and documents. An authenticator app adds a 6-digit code from your phone to every sign-in, so a stolen email code alone can't get in.</p>
      <ul class="apps"><li>Google Authenticator</li><li>Microsoft Authenticator</li><li>Termii Authenticator</li></ul>
      <p class="t">Takes about two minutes.</p>
      <div class="bt"><button class="btn" type="button" @click="go">Set it up now</button><button class="btn secondary" type="button" @click="later">Remind me later</button></div>
    </div>
  </AppModal>
</template>
<style scoped>
.nz { text-align: center; padding: 8px 4px 4px; }
.ic { display: inline-grid; place-items: center; width: 64px; height: 64px; border-radius: 50%; background: #e8eef6; color: var(--c-navy, #0c1a2e); }
h2 { margin: 14px 0 8px; font-size: 24px; } p { margin: 0 auto 12px; max-width: 420px; color: var(--c-muted); line-height: 1.5; } .t { font-size: 13px; }
.apps { list-style: none; padding: 0; margin: 4px 0 12px; display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; } .apps li { background: var(--c-paper-2, #f3f2ee); padding: 4px 10px; font-size: 13px; }
.bt { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin-top: 6px; }
</style>
