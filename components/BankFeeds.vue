<script setup lang="ts">
// Live bank balances through Plaid (US banks), with a total in the reporting currency. For a company with accounts
// outside the US (or a group), it says these are part of the cash, not all of it.
// With `link` (Financials, the dashboard, when Banking is on the plan) it is one line pointing to Banking, where the
// accounts are shown and managed, so they are not managed in two places.
// assign (Aidi OS Banking): Manage also lists every account with the company it belongs to, so one bank login shared
// by several companies (one Chase login for Aidi Ventures, Telroi…) is split account by account.
const props = withDefaults(defineProps<{ compact?: boolean; entity?: string | null; link?: string | null; assign?: boolean }>(), { compact: false, entity: null, link: null, assign: false })
const emit = defineEmits<{ changed: [] }>()
interface A { id: string; item_id: string; name: string; mask: string | null; type?: string | null; subtype: string | null; debt?: boolean; currency: string; current: string | null; available: string | null; updated_at: string; institution: string | null; error: string | null; entity_id?: string | null }
const { data, refresh } = await useFetch<{ ng?: boolean; available?: boolean; manage?: boolean; enabled: boolean; env: string; items: { id: string; institution: string | null; error: string | null }[]; accounts: A[]; total: number; owed?: number; currency: string; coverage?: { reported: number | null; as_of: string | null; share: number | null; partial: boolean; group: boolean } | null }>('/api/plaid/accounts', { query: computed(() => (props.entity ? { entity: props.entity } : {})), key: 'plaid-accounts' + (props.entity ? ':' + props.entity : '') })

const SYM: Record<string, string> = { USD: '$', NGN: '₦', GBP: '£', EUR: '€' }
const fmt = (v: string | number | null, c: string) => (v === null ? '—' : (SYM[c] ?? c + ' ') + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const pl = usePlaidLink(async () => { emit('changed'); await refresh() }, () => props.entity), { busy, msg, connect, reconnect, resync, disconnect } = pl
const manage = ref(false)
type Co = { id: string; name: string }
const cos = computed(() => ((data.value as { companies?: Co[] } | null)?.companies ?? []))
const skipped = computed(() => ((data.value as { skipped?: { id: string; item_id: string; name: string; mask: string | null; reason: string; institution: string | null }[] } | null)?.skipped ?? []))
const mv = ref(''), mvMsg = ref('')
const errOf = (e: unknown) => (e as { data?: { error?: { message?: string } } }).data?.error?.message ?? 'That did not work.'
async function moveTo(a: A, entityId: string) { if (!entityId) return; mv.value = a.id; mvMsg.value = ''; try { await $fetch('/api/plaid/accounts/' + a.id, { method: 'POST', body: { entity_id: entityId } }); await refresh(); emit('changed') } catch (e) { mvMsg.value = errOf(e) } finally { mv.value = '' } }
async function takeOut(a: A) { if (!await askConfirm('Leave out ' + a.name + (a.mask ? ' ··' + a.mask : '') + '? It stays connected at the bank, but its balance and payments are not counted. You can use it again here.')) return; mv.value = a.id; mvMsg.value = ''; try { await $fetch('/api/plaid/accounts/' + a.id, { method: 'POST', body: { remove: true } }); await refresh(); emit('changed') } catch (e) { mvMsg.value = errOf(e) } finally { mv.value = '' } }
async function useAgain(s: { id: string }, entityId: string) { mv.value = s.id; mvMsg.value = ''; try { await $fetch('/api/plaid/skipped/' + s.id, { method: 'POST', body: entityId ? { entity_id: entityId } : {} }); await refresh(); emit('changed') } catch (e) { mvMsg.value = errOf(e) } finally { mv.value = '' } }
// Cards and loans are money owed: shown after the bank accounts, marked as owed, and not in the balance.
const cash = computed(() => (data.value?.accounts ?? []).filter((a) => !a.debt))
const sorted = computed(() => [...(data.value?.accounts ?? [])].sort((a, b) => Number(!!a.debt) - Number(!!b.debt)))
const newest = computed(() => (data.value?.accounts ?? []).reduce((m, a) => (a.updated_at > m ? a.updated_at : m), ''))
const short = (v: number, c: string) => briefMoney(v, c)
const ago = (d: string) => { const m = Math.round((Date.now() - new Date(d).getTime()) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago' }
</script>
<template>
  <!-- Live bank balances as a slim strip: the total, then one small card per account, scrolling sideways if there are many. -->
  <NuxtLink v-if="link && data && data.available !== false && data.accounts.length" :to="link" class="bf ln">
    <span class="tt"><span class="live"><i />Live</span><b>Bank balances</b><span class="tot">{{ fmt(data.total, data.currency) }}</span><span class="mut">{{ cash.length }} account{{ cash.length === 1 ? '' : 's' }}{{ data.owed ? ' · cards and loans owed ' + fmt(data.owed, data.currency) : '' }}{{ newest ? ' · updated ' + ago(newest) : '' }}{{ data.coverage?.partial ? ' · US accounts only' : '' }}</span></span>
    <span class="go">Accounts in Banking<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6" /></svg></span>
  </NuxtLink>
  <div v-else-if="!link && data && data.available !== false && (data.accounts.length || (data.manage && data.enabled))" class="bf" :class="{ cmp: compact }">
    <div class="top">
      <div class="tt"><span class="live"><i />Live</span><b>Bank balances</b>
        <template v-if="data.accounts.length"><span class="tot">{{ fmt(data.total, data.currency) }}</span><span class="mut">{{ cash.length }} account{{ cash.length === 1 ? '' : 's' }}{{ data.owed ? ' · cards and loans owed ' + fmt(data.owed, data.currency) : '' }}{{ newest ? ' · updated ' + ago(newest) : '' }}{{ data.env === 'sandbox' ? ' · sandbox' : '' }}</span></template>
        <span v-else class="mut">{{ data.enabled ? 'Connect a US bank for live balances.' : data.ng ? 'Bank connections for Nigerian banks are coming soon.' : 'Bank connections are not set up yet.' }}</span></div>
      <div class="acts"><button v-if="data.accounts.length" class="ic" type="button" title="Refresh balances" aria-label="Refresh balances" @click="refresh()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" /></svg></button>
        <button v-if="data.items.length && data.manage" class="lk" type="button" @click="manage = !manage">{{ manage ? 'Done' : 'Manage' }}</button>
        <button v-if="data.enabled && data.manage" class="btn sm" :class="{ secondary: data.accounts.length }" :disabled="busy" @click="connect">{{ busy ? 'Opening…' : data.accounts.length ? '+ Add bank' : 'Connect a bank' }}</button></div>
    </div>
    <div v-if="data.accounts.length" class="cards">
      <div v-for="a in sorted.slice(0, compact ? 6 : 50)" :key="a.id" class="bc" :class="{ debt: a.debt }">
        <div class="r1"><span class="inst">{{ a.institution ?? 'Bank' }}</span><span class="mask">{{ a.mask ? '•• ' + a.mask : '' }}</span></div>
        <div class="nm" :title="a.name">{{ a.name.toLowerCase() }}<em>{{ a.subtype ?? '' }}</em></div>
        <div class="bal">{{ a.debt && a.current !== null ? fmt(Math.abs(Number(a.current)), a.currency) : fmt(a.current, a.currency) }}<small v-if="a.debt"> owed</small></div>
        <div class="av">{{ a.available !== null && a.available !== a.current ? (a.debt ? 'Credit available ' : 'Available ') + fmt(a.available, a.currency) : a.error ? 'Needs attention' : '\u00a0' }}</div>
      </div>
    </div>
    <div v-if="manage" class="mg"><div v-for="it in data.items" :key="it.id" class="mi"><b>{{ it.institution ?? 'Bank' }}</b><span v-if="it.error" class="err">Needs attention: {{ it.error }}</span><button v-if="it.error" class="lk" type="button" :disabled="busy" @click="reconnect(it.id)">Reconnect</button><button v-if="!it.error" class="lk rs" type="button" @click="resync(it.id, it.institution)">Resync</button><button class="lk red" type="button" @click="disconnect(it.id, it.institution)">Disconnect</button></div></div>
    <div v-if="manage && assign && cos.length" class="asg">
      <p class="ah"><b>Which company each account belongs to</b><span>One bank login can hold accounts for several companies. Choose each account's company; its balance and payments move with it.</span></p>
      <div v-for="a in sorted" :key="a.id" class="ar"><span class="an">{{ a.institution ?? 'Bank' }} · {{ a.name }}<em v-if="a.mask"> ··{{ a.mask }}</em><em v-if="a.debt"> · card or loan</em></span>
        <select :value="a.entity_id ?? ''" :disabled="mv === a.id" :aria-label="'Company for ' + a.name" @change="moveTo(a, ($event.target as HTMLSelectElement).value)"><option value="" disabled>Choose…</option><option v-for="c in cos" :key="c.id" :value="c.id">{{ c.name }}</option></select>
        <button class="lk red" type="button" :disabled="mv === a.id" @click="takeOut(a)">Not ours</button></div>
      <template v-if="skipped.length"><p class="ah sm"><b>Left out</b><span>Duplicates of accounts already connected, or taken out by hand.</span></p>
        <div v-for="x in skipped" :key="x.id" class="ar"><span class="an">{{ x.institution ?? 'Bank' }} · {{ x.name }}<em v-if="x.mask"> ··{{ x.mask }}</em><em> · {{ x.reason === 'duplicate' ? 'already connected' : 'left out' }}</em></span>
          <select :disabled="mv === x.id" :aria-label="'Use ' + x.name + ' for'" @change="useAgain(x, ($event.target as HTMLSelectElement).value)"><option value="">Use it for…</option><option v-for="c in cos" :key="c.id" :value="c.id">{{ c.name }}</option></select><span /></div></template>
      <p v-if="mvMsg" class="error">{{ mvMsg }}</p>
    </div>
    <p v-else-if="data.items.some((i) => i.error)" class="err">{{ data.items.filter((i) => i.error).map((i) => (i.institution ?? 'A bank') + ' needs attention').join(' · ') }}. <button v-if="data.manage" class="lk" type="button" :disabled="busy" @click="reconnect(data.items.find((i) => i.error)!.id)">Reconnect</button> <button class="lk" type="button" @click="manage = true">Manage</button></p>
    <p v-if="data.coverage?.partial" class="cov"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg><span>US accounts only{{ data.coverage.reported ? ': ' + short(data.total, data.currency) + ' of the ' + short(data.coverage.reported, data.currency) + ' cash in Financials' + (data.coverage.as_of ? ' (' + new Date(data.coverage.as_of + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) + ')' : '') : '' }}. Cash, runway and forecasts use Financials.</span></p>
    <p v-if="msg" class="error">{{ msg }}</p>
  </div>
</template>
<style scoped>
.bf.ln { flex-direction: row; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 11px 16px; text-decoration: none; color: inherit; } .bf.ln:hover { border-color: var(--c-rule-strong); }
.go { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--c-blue-deep); white-space: nowrap; } .go svg { width: 14px; height: 14px; }
.asg { display: flex; flex-direction: column; border-top: 1px solid var(--c-line-soft); padding-top: 10px; } .ah { margin: 0 0 6px; display: flex; flex-direction: column; gap: 2px; font-size: 13px; } .ah span { color: var(--c-muted); font-size: 12.5px; } .ah.sm { margin-top: 12px; }
.ar { display: grid; grid-template-columns: minmax(0, 1fr) 220px 64px; gap: 12px; align-items: center; padding: 7px 0; border-top: 1px solid var(--c-line-soft); font-size: 13.5px; } .an { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .an em { font-style: normal; color: var(--c-muted); }
.ar .lk.red { margin-left: 0; justify-self: end; } .ar select { font: inherit; font-size: 13px; padding: 6px 8px; border: 1px solid var(--c-rule-strong); background: #fff; border-radius: 0; width: 100%; }
@media (max-width: 640px) { .ar { grid-template-columns: 1fr; gap: 6px; } }
.bf { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; background: #fff; border: 1px solid var(--c-line-soft, var(--c-rule)); }
.top { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.tt { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; min-width: 0; } .tt b { font-size: 14px; font-weight: 600; color: var(--c-ink); }
.live { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--c-blue-deep); align-self: center; }
.live i { width: 7px; height: 7px; border-radius: 50%; background: #3b82c4; box-shadow: 0 0 0 0 rgba(59,130,196,.5); animation: pulse 2s infinite; }
@keyframes pulse { 70% { box-shadow: 0 0 0 6px rgba(59,130,196,0); } 100% { box-shadow: 0 0 0 0 rgba(59,130,196,0); } }
@media (prefers-reduced-motion: reduce) { .live i { animation: none; } }
.tot { font-size: 18px; font-weight: 600; color: var(--c-navy); font-variant-numeric: tabular-nums; } .mut { color: var(--c-muted); font-size: 12.5px; }
.acts { display: flex; align-items: center; gap: 12px; } .btn.sm { height: 30px; padding: 0 12px; font-size: 13px; }
.ic { width: 30px; height: 30px; display: grid; place-items: center; background: none; border: 1px solid var(--c-rule-strong); color: var(--c-ink-soft); cursor: pointer; } .ic:hover { color: var(--c-navy); } .ic svg { width: 15px; height: 15px; }
.lk { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; color: var(--c-blue-deep); cursor: pointer; } .lk.red { color: var(--c-danger); margin-left: auto; } .lk.rs { margin-left: auto; } .lk.rs + .lk.red { margin-left: 12px; }
.cards { display: flex; gap: 10px; overflow-x: auto; padding-bottom: 2px; scrollbar-width: thin; }
.bc { position: relative; flex: 0 0 216px; height: 128px; padding: 8px 13px; display: flex; flex-direction: column; color: #fff; overflow: hidden;
  background: linear-gradient(135deg, #0c1a2e 0%, #183456 100%); }
.bc::after { content: ''; position: absolute; right: -36px; top: -46px; width: 120px; height: 120px; border-radius: 50%; background: rgba(120,170,230,.16); pointer-events: none; }
.bc.debt { background: linear-gradient(135deg, #2b3340 0%, #444e5e 100%); }
.r1 { display: flex; justify-content: space-between; gap: 8px; font-size: 11px; letter-spacing: .04em; text-transform: uppercase; opacity: .8; } .inst { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .mask { font-variant-numeric: tabular-nums; white-space: nowrap; }
.nm { margin-top: 3px; font-size: 12px; text-transform: capitalize; opacity: .75; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .nm em { font-style: normal; margin-left: 6px; opacity: .8; text-transform: lowercase; }
.bal small { font-size: 11px; font-weight: 500; opacity: .75; } .bal { margin-top: auto; font-size: 18px; font-weight: 600; letter-spacing: -.01em; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.av { font-size: 11px; opacity: .7; white-space: nowrap; }
.mg { display: flex; flex-direction: column; border-top: 1px solid var(--c-rule); } .mi { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--c-rule); font-size: 13px; }
.err { font-size: 12px; color: var(--c-danger); margin: 0; }
.cov { display: flex; gap: 6px; align-items: flex-start; margin: 0; font-size: 12px; color: var(--c-muted); } .cov svg { width: 14px; height: 14px; flex: none; margin-top: 1px; }
.error { color: var(--c-danger); font-size: 13px; margin: 0; }
</style>
