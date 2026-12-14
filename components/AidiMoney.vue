<script setup lang="ts">
// Aidi → Accounts → Money: the client's own Aidi Money, on the same pages Aidi Business uses (BizMoney): Overview,
// Transactions, Payees, Statements and Send. US: first the steps to open their own US account (identity, or company
// verification for a business), then the Money pages. Nigeria: naira and stablecoins. Data: /api/w/money.
provide('moneyApi', '/api/w/money')
const { data, refresh, pending } = await useFetch<Record<string, any>>('/api/w/money', { key: 'inv-/api/w/money' })
const us = computed(() => data.value?.country === 'US')
</script>
<template>
  <div class="am">
    <div v-if="pending && !data" class="card mut">Loading…</div>
    <section v-else-if="data && !data.on" class="card emp">
      <span class="ei"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="13" /><path d="M3 10h18M7 15h3" /></svg></span>
      <b>Aidi Money is not switched on for you yet</b>
      <span>{{ us ? 'A US dollar account in your own name, with USDC, payees, payouts and statements.' : 'Naira and stablecoins: receive, hold, convert and pay.' }} Ask your adviser to switch it on.</span>
    </section>
    <template v-else-if="data && !data.live">
      <section class="card hd"><b>Open Aidi Money</b><span class="mut">{{ us ? 'Your own US account, held in your name by a regulated custodian. Verify once, then your account number appears here.' : 'Set up naira and stablecoins.' }}</span></section>
      <BitgoCard v-if="data.caas" api="/api/w/money" :c="data.caas" :usd="0" :usdc="0" @changed="refresh()" />
      <BridgeCard v-else-if="data.bridge" api="/api/w/money" :b="data.bridge" @changed="refresh()" />
    </template>
    <BizMoney v-else-if="data" :view="data" :can-move="true" @refresh="refresh()" />
  </div>
</template>
<style scoped>
.am { display: flex; flex-direction: column; gap: 12px; }
.mut { color: var(--c-muted); }
.emp { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px; padding: 44px 24px; }
.emp b { font-size: 15px; } .emp span:not(.ei) { font-size: 13px; color: var(--c-muted); max-width: 460px; line-height: 1.5; }
.ei { width: 44px; height: 44px; border-radius: 50%; background: #e6eef6; color: var(--c-blue-deep); display: grid; place-items: center; } .ei svg { width: 22px; height: 22px; }
.hd { display: flex; flex-direction: column; gap: 4px; } .hd b { font-size: 15px; } .hd span { font-size: 13px; }
</style>
