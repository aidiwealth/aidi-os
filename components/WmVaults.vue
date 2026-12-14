<script setup lang="ts">
// Admins: BitGo vaults for stablecoins (one per asset and network), what each holds against what clients are owed,
// and when each money provider's keys were last rotated (Slack reminds after 90 days).
interface V { id: string; asset: string; network: string; coin: string; wallet_id: string; wallet_type: string; decimals: number; rotate_each_deposit: boolean; active: boolean; busha_network?: string | null; busha_inbound?: string | null; balance: number | null; error: string | null; owed: number }
const { data, refresh } = await useFetch<{ vaults: V[]; bitgo: { ready: boolean; prod: boolean; webhook: string }; busha: boolean; keys: Record<string, string> }>('/api/wm/vaults', { server: false })
const f = reactive({ id: '' as string | undefined, asset: 'USDT', network: 'tron', coin: '', wallet_id: '', wallet_type: 'custody-multisig', decimals: 6, rotate_each_deposit: false, active: true, busha_network: '' as string | null, open: false })
const msg = ref(''); const busy = ref(false)
const err = (e: unknown) => (e as { data?: { data?: { error?: { message?: string } } } }).data?.data?.error?.message ?? 'Something went wrong.'
function edit(v?: V) { Object.assign(f, v ? { ...v } : { id: undefined, asset: 'USDT', network: 'tron', coin: '', wallet_id: '', wallet_type: 'custody-multisig', decimals: 6, rotate_each_deposit: false, active: true, busha_network: '' }); f.open = true; msg.value = '' }
async function save() { busy.value = true; msg.value = ''; try { const { open: _o, ...body } = f; await $fetch('/api/wm/vaults', { method: 'POST', body: { ...body, id: f.id || undefined } }); f.open = false; await refresh() } catch (e) { msg.value = err(e) } finally { busy.value = false } }
async function rotated(p: string) { await $fetch('/api/wm/vaults', { method: 'POST', body: { rotated: p } }); await refresh() }
const age = (d?: string) => (d ? Math.floor((Date.now() - Date.parse(d)) / 86400000) : null)
const PROV = ['bitgo', 'bridge', 'busha', 'nomba', 'alpaca', 'plaid']
</script>
<template>
  <div v-if="data" class="card blk">
    <h3>Stablecoin vaults (BitGo, Nigerian clients)</h3>
    <p class="mut">{{ data.bitgo.ready ? 'BitGo connected (' + (data.bitgo.prod ? 'production' : 'test') + ').' : 'Set NUXT_BITGO_ACCESS_TOKEN and NUXT_BITGO_ENV on the server to connect BitGo.' }} BitGo webhook (transfer events): <code>{{ data.bitgo.webhook }}</code>. In BitGo, set the wallet policies too: allowlist-only sends, approvals above a limit, and IP-restrict the access token to Aidi's server.</p>
    <table v-if="data.vaults.length" class="vt"><thead><tr><th>Asset</th><th>Network</th><th>BitGo wallet</th><th class="n">In vault</th><th class="n">Owed to clients</th><th /></tr></thead>
      <tbody><tr v-for="v in data.vaults" :key="v.id" :class="{ off: !v.active }"><td>{{ v.asset }}</td><td>{{ v.network }}<em v-if="v.rotate_each_deposit">new address each deposit</em></td><td><code>{{ v.coin }}</code> · {{ v.wallet_id.slice(0, 10) }}… · {{ v.wallet_type }}</td>
        <td class="n">{{ v.error ? 'error' : v.balance == null ? '—' : v.balance.toLocaleString('en-US', { maximumFractionDigits: 2 }) }}</td><td class="n">{{ v.owed.toLocaleString('en-US', { maximumFractionDigits: 2 }) }}</td><td class="n"><button class="lk" @click="edit(v)">Edit</button></td></tr></tbody></table>
    <p v-else class="mut">No vaults yet. Add one per asset and network you support (e.g. USDT on tron, USDC on ethereum).</p>
    <p><button class="btn sm secondary" @click="edit()">Add a vault</button></p>
    <div v-if="f.open" class="vf">
      <label>Asset<select v-model="f.asset"><option>USDT</option><option>USDC</option></select></label>
      <label>Network<select v-model="f.network"><option v-for="n in ['tron', 'ethereum', 'polygon', 'base', 'arbitrum', 'solana', 'bsc']" :key="n">{{ n }}</option></select></label>
      <label>BitGo coin<input v-model="f.coin" placeholder="as in BitGo, e.g. trx:usdt or ttrx:usdt"></label>
      <label>BitGo wallet ID<input v-model="f.wallet_id" placeholder="from the wallet's settings in BitGo"></label>
      <label>Wallet type<select v-model="f.wallet_type"><option value="custody-multisig">Custody multisig</option><option value="custody-mpc">Custody MPC</option></select></label>
      <label>Decimals<input v-model.number="f.decimals" type="number" min="0" max="18"></label>
      <label>Busha network name<input v-model="f.busha_network" placeholder="blank = usual (TRX for Tron, ETH for Ethereum)"></label>
      <label class="ck"><input v-model="f.rotate_each_deposit" type="checkbox"> New deposit address after each deposit (more privacy; small sweep fees)</label>
      <label class="ck"><input v-model="f.active" type="checkbox"> Active</label>
      <p v-if="msg" class="error">{{ msg }}</p>
      <p><button class="btn sm" :disabled="busy || !f.coin || !f.wallet_id" @click="save">Save vault</button> <button class="btn sm secondary" @click="f.open = false">Cancel</button></p>
    </div>
    <h4>Keys</h4>
    <p class="mut">Rotate each provider's keys every 90 days, and at once if someone leaves. Slack reminds you when one is due.</p>
    <div v-for="p in PROV" :key="p" class="kr"><span>{{ p }}</span><span :class="{ bad: age(data.keys[p]) == null || age(data.keys[p])! > 90 }">{{ data.keys[p] ? 'rotated ' + data.keys[p] + ' (' + age(data.keys[p]) + ' days ago)' : 'not recorded' }}</span><button class="lk" @click="rotated(p)">Rotated today</button></div>
  </div>
</template>
<style scoped>
.vt { width: 100%; border-collapse: collapse; margin: 8px 0; } .vt th { text-align: left; font-weight: 400; font-size: 12.5px; color: var(--c-muted); padding: 6px 8px; border-bottom: 1px solid var(--c-rule); } .vt td { padding: 8px; border-bottom: 1px solid var(--c-rule); font-size: 13.5px; } .vt em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); } .vt .n { text-align: right; } .vt tr.off td { opacity: .5; }
.vf { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; padding: 12px; background: var(--c-paper-2); margin: 8px 0; } .vf label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; } .vf .ck { flex-direction: row; align-items: center; grid-column: 1 / -1; }
.vf input, .vf select { font: inherit; padding: 6px 8px; border: 1px solid var(--c-rule-strong); }
.kr { display: flex; gap: 14px; align-items: baseline; padding: 6px 0; border-bottom: 1px solid var(--c-rule); font-size: 13.5px; } .kr span:first-child { width: 80px; text-transform: capitalize; } .kr .bad { color: #b3261e; } .kr .lk { margin-left: auto; }
.lk { background: none; border: 0; padding: 0; color: var(--c-blue-deep); cursor: pointer; font: inherit; font-size: 13px; } code { font-size: 12px; }
</style>
