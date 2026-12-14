<script setup lang="ts">
// Stablecoins (USDT and USDC in custody), laid out like a wallet app: the balance in dollars, a tile for each coin, and
// Receive · Send · Convert. Receive: pick the network, then the address as text and as a QR code. Send: only to saved
// addresses that have passed their waiting time, within the daily limit; saving an address needs the authenticator
// code. Convert: naira ↔ stablecoin at a locked price (Nigeria). Staff see the same, read-only, plus Send via BitGo / Reject on
// requests. Data and actions are the investing API's (stable_* actions).
import QRCode from 'qrcode'
const props = defineProps<{ api: string; staff?: boolean; preview?: boolean }>()
const { data, refresh } = await useFetch<Record<string, any>>(() => props.api, { key: 'inv-' + props.api })
// US customers: the money is in their own Bridge account; sends go straight to Bridge (no staff step, no new addresses).
const ownName = computed(() => ['bridge', 'bitgo'].includes(data.value?.stable?.held_by))
interface St { convert: boolean; deposits: boolean; hold_hours: number; daily: number; balances: Record<string, number>; networks: { id: string; asset: string; network: string; address: string | null }[]; allowlist: { id: string; asset: string; network: string; address: string; label: string | null; usable_from: string }[]; txns: Record<string, any>[] }
const st = computed(() => (data.value?.stable ?? null) as St | null)
const COINS = [{ c: 'USDT', name: 'Tether' }, { c: 'USDC', name: 'USD Coin' }]
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
// The network with its token standard, as exchanges name it when you withdraw.
const NETS: Record<string, string> = { tron: 'Tron (TRC-20)', ethereum: 'Ethereum (ERC-20)', polygon: 'Polygon', solana: 'Solana', bsc: 'BNB Chain (BEP-20)', base: 'Base', arbitrum: 'Arbitrum' }
const netName = (n: string) => NETS[n] ?? cap(n)
// The address in groups of four, easier to check by eye against the sender's screen.
const groups = (a: string) => a.match(/.{1,4}/g) ?? [a]
const copied = ref(false)
const num = (v: number, dp = 2) => Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })
const usd = (v: number) => '$' + num(v)
const total = computed(() => COINS.reduce((s, x) => s + Number(st.value?.balances?.[x.c] ?? 0), 0))
const nets = (c: string) => (st.value?.networks ?? []).filter((n) => n.asset === c)

const coin = ref('USDT')
type Mode = 'recv' | 'send' | 'conv' | 'trade' | 'naira'
const modes = computed(() => [st.value?.deposits ? ['recv', '↙', 'Receive'] : null, st.value?.deposits ? ['send', '↗', 'Send'] : null, st.value?.convert && !props.staff ? ['conv', '⇄', 'Convert'] : null, data.value?.trade?.on && data.value.trade.open && !props.staff ? ['trade', '↗', 'Invest'] : null, data.value?.ng && !props.staff ? ['naira', '₦', 'Naira'] : null].filter(Boolean) as [Mode, string, string][])
const mode = ref<Mode>('recv')
watchEffect(() => { if (modes.value.length && !modes.value.some((m) => m[0] === mode.value)) mode.value = modes.value[0]![0] })

const busy = ref(''), msg = ref(''), ok = ref('')
async function act(action: string, body: Record<string, unknown> = {}, url = props.api) {
  if (props.preview && !props.staff) { msg.value = 'Preview only.'; return null }
  busy.value = action; msg.value = ''; ok.value = ''
  try { const r = await $fetch<Record<string, any>>(url, { method: 'POST', body: { action, ...body } }); await refresh(); return r }
  catch (e) { const x = e as { statusCode?: number; data?: { data?: { error?: { message?: string } } } }; msg.value = x.data?.data?.error?.message ?? (x.statusCode === 504 || x.statusCode === 524 ? 'That took too long to answer. Try again in a minute.' : 'Something went wrong' + (x.statusCode ? ' (' + x.statusCode + ')' : '') + '. Try again.'); return null }
  finally { busy.value = '' }
}

// Receive: the chosen network's address, and its QR code.
const net = ref('')
watchEffect(() => { const ns = nets(coin.value); if (!ns.some((n) => n.id === net.value)) net.value = ns[0]?.id ?? '' })
const vault = computed(() => (st.value?.networks ?? []).find((n) => n.id === net.value) ?? null)
const addr = ref('')
watch(vault, (v) => { addr.value = v?.address ?? '' }, { immediate: true })
const qr = ref('')
watch(addr, async (a) => { qr.value = a ? await QRCode.toString(a, { type: 'svg', margin: 1, color: { dark: '#0c1a2e', light: '#ffffff' } }) : '' }, { immediate: true })
async function showAddress(fresh = false) { const r = await act('stable_address', { vault_id: net.value, fresh }); if (r?.address) addr.value = r.address }
async function copy() { try { await navigator.clipboard.writeText(addr.value); copied.value = true; setTimeout(() => (copied.value = false), 2000) } catch { msg.value = 'Copy did not work; select the address and copy it.' } }

// Send: saved addresses for this coin, amount, today's limit.
const ready = (u: string) => new Date(u) <= new Date()
const saved = computed(() => (st.value?.allowlist ?? []).filter((a) => a.asset === coin.value))
const short = (a: string) => a.slice(0, 6) + '…' + a.slice(-6)
const ini = (s: string | null) => (s ?? 'Address').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
const pick = ref(''), amount = ref<string | number>('')
const avail = computed(() => Number(st.value?.balances?.[coin.value] ?? 0))
const usedToday = computed(() => (st.value?.txns ?? []).filter((t) => COINS.some((x) => x.c === t.currency) && t.status !== 'rejected' && Date.parse(t.created_at) > Date.now() - 86400e3 && (t.kind === 'withdrawal' || (t.kind === 'deposit' && t.detail?.conversion))).reduce((s, t) => s + Number(t.amount), 0))
async function send() {
  const a = saved.value.find((x) => x.id === pick.value)
  if (!a || !Number(amount.value)) return
  if (a.network === 'ach' || a.network === 'bank' || a.network === 'wire' ? !await askConfirm('Send $' + amount.value + ' to ' + (a.label ?? 'your bank') + '? It arrives by ACH, usually in 1 to 2 working days.') : !await askConfirm('Send ' + amount.value + ' ' + a.asset + ' to ' + (a.label ? a.label + ' (' + short(a.address) + ')' : short(a.address)) + ' on ' + cap(a.network) + '? Check the address carefully: crypto sent to a wrong address cannot be recovered.')) return
  const r = await act('stable_withdraw', { asset: a.asset, allow_id: a.id, amount: Number(amount.value) })
  if (r) { ok.value = ownName.value ? 'Sent. It shows below as it moves.' : 'Requested. We review it, then our custodian sends it.'; amount.value = '' }
}
const add = reactive({ open: false, network: '', address: '', label: '', code: '' })
watchEffect(() => { if (!nets(coin.value).some((n) => n.network === add.network)) add.network = nets(coin.value)[0]?.network ?? '' })
async function saveAddress() { const r = await act('stable_allow_add', { asset: coin.value, network: add.network, address: add.address.trim(), label: add.label, code: add.code }); if (r) { ok.value = 'Saved. It can be used from ' + new Date(r.usable_from).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + '.'; Object.assign(add, { open: false, address: '', label: '', code: '' }) } }
async function removeAddress(id: string) { if (await askConfirm('Remove this saved address?')) await act('stable_allow_remove', { allow_id: id }) }

// Convert: naira ↔ the chosen coin, at a price held for a minute.
const cv = reactive({ dir: 'buy' as 'buy' | 'sell', amount: '' as string | number, quote: null as null | { token: string; pay: number; get: number; rate: number; expires_at: string } })
const left = ref(0); let qt: ReturnType<typeof setInterval> | undefined
onBeforeUnmount(() => clearInterval(qt))
async function quote() { cv.quote = null; const r = await act('stable_quote', { asset: coin.value, amount: Number(cv.amount) }); if (r?.quote) { cv.quote = r.quote; clearInterval(qt); const tick = () => { left.value = Math.max(0, Math.round((Date.parse(cv.quote!.expires_at) - Date.now()) / 1000)); if (!left.value) clearInterval(qt) }; tick(); qt = setInterval(tick, 1000) } }
async function convert() { if (!cv.quote) return; const r = await act('stable_convert', { token: cv.quote.token }); cv.quote = null; if (r) { ok.value = 'Done: ' + Number(r.received).toLocaleString('en-US') + ' ' + r.get_currency + ' added.'; cv.amount = '' } }

// Activity: this wallet's movements, newest first.
const STATE: Record<string, [string, string]> = { requested: ['Waiting for approval', 'wn'], approved: ['Approved', 'wn'], sent: ['Sending', 'wn'], pending: ['Pending', 'wn'], confirmed: ['', ''], rejected: ['Rejected', 'bad'], failed: ['Failed', 'bad'] }
const rows = computed(() => (st.value?.txns ?? []).map((t) => {
  const d = (t.detail ?? {}) as Record<string, any>, out = t.kind === 'withdrawal' || t.kind === 'fee'
  const ngIn = !!d.busha && t.kind === 'deposit', ngOut = !!d.cashout
  const title = ngIn ? 'Added naira → ' + t.currency : ngOut ? 'Cashed out to ' + d.cashout.bank + ' ••' + d.cashout.last4 : d.trade ? 'Moved to trading' + (d.trade.usd ? ' · $' + Number(d.trade.usd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '') : d.conversion ? (out ? 'Converted ' + t.currency + ' to ' + (d.get?.currency ?? 'naira') : 'Converted ' + (d.pay?.currency ?? 'naira') + ' to ' + t.currency) : out ? 'Sent ' + t.currency : 'Received ' + t.currency
  const to = d.crypto?.address ? (saved.value.concat(st.value?.allowlist ?? []).find((a) => a.address === d.crypto.address)?.label ?? '') : ''
  const bst = String(d.busha?.state ?? '')
  const sub = ngIn ? '₦' + Number(d.busha.ngn ?? 0).toLocaleString('en-NG') : ngOut ? (d.busha?.ngn ? '≈ ₦' + Number(d.busha.ngn).toLocaleString('en-NG') : 'to ' + d.cashout.name) : d.conversion ? 'at ' + Number(d.rate ?? 0).toLocaleString('en-US') : cap(String(d.network ?? d.crypto?.network ?? '')) + (d.crypto?.address ? ' · to ' + (to ? to + ' ' : '') + '…' + String(d.crypto.address).slice(-6) : '') + (t.status === 'confirmed' && !out ? ' · confirmed' : '')
  const stx: [string, string] | null = ngIn && t.status === 'pending' ? (bst === 'awaiting_naira' ? ['Waiting for your naira', 'wn'] : ['Arriving', 'wn']) : ngOut && t.status === 'confirmed' ? (bst === 'paid' ? ['Paid to bank', ''] : bst.startsWith('failed') ? ['Bank payment failed', 'bad'] : ['Paying your bank', 'wn']) : null
  return { t, title, sub, out, icon: d.conversion || ngIn || ngOut ? 'swap' : out ? 'up' : 'down', st: stx ?? STATE[t.status] ?? [cap(String(t.status)), 'wn'] }
}))
const day = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const ICON: Record<string, string> = { up: '<path d="M7 17 17 7M9 7h8v8"/>', down: '<path d="M17 7 7 17M15 17H7V9"/>', swap: '<path d="M7 7h11l-3-3M17 17H6l3 3"/>', flow: '<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>' }
</script>
<template>
  <div class="sw">
    <section v-if="!st" class="pn"><div class="emp"><b>Stablecoins aren't switched on{{ staff ? '' : ' for your account yet' }}</b><span>{{ staff ? 'Turn them on in Wealth → Settings → Stablecoins.' : 'Your adviser will tell you when they are.' }}</span></div></section>
    <template v-else>
      <section class="pn">
        <div class="hd">
          <div><span class="lb">Stablecoin balance</span><b class="big">{{ usd(total) }}</b><span class="tr"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M8.5 12l2.5 2.5 4.5-5" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>{{ ownName ? 'Held in ' + (staff ? 'the client\'s' : 'your') + ' own name by a licensed custodian' + (staff ? ' (' + (data?.stable?.held_by === 'bitgo' ? 'BitGo' : 'Bridge') + ')' : '') : 'Held for ' + (staff ? 'the client' : 'you') + ' with a regulated custodian' }}<i>·</i>{{ ownName ? '1 USDC ≈ $1' : '1 USDT or USDC ≈ $1' }}</span></div>
          <div v-if="modes.length" class="seg" role="tablist"><button v-for="[k, ic, l] in modes" :key="k" type="button" role="tab" :class="{ on: mode === k }" :aria-selected="mode === k" @click="mode = k; msg = ''; ok = ''">{{ ic }} {{ l }}</button></div>
        </div>
        <div class="coins">
          <button v-for="x in COINS" :key="x.c" type="button" class="cn" :class="{ on: coin === x.c }" @click="coin = x.c"><span class="ti" :class="x.c">{{ x.c === 'USDT' ? '₮' : '$' }}</span><span class="nm"><b>{{ x.c }} <small>{{ x.name }}</small></b><span class="np"><i v-for="n in nets(x.c)" :key="n.id">{{ netName(n.network) }}</i><i v-if="!nets(x.c).length" class="ns">Not set up</i></span></span><span class="r"><b>{{ num(Number(st.balances?.[x.c] ?? 0)) }}</b><em>≈ {{ usd(Number(st.balances?.[x.c] ?? 0)) }}</em></span></button>
        </div>
      </section>
      <p v-if="ok" class="okm">{{ ok }}</p><p v-if="msg" class="error">{{ msg }}</p>

      <!-- Receive -->
      <section v-if="mode === 'recv' && st.deposits" class="pn">
        <h3>Receive {{ coin }}{{ vault ? ' on ' + cap(vault.network) : '' }}</h3>
        <div v-if="nets(coin).length > 1" class="chips"><button v-for="n in nets(coin)" :key="n.id" type="button" class="chip" :class="{ on: net === n.id }" @click="net = n.id">{{ coin }} · {{ cap(n.network) }}</button></div>
        <p v-if="!nets(coin).length" class="mut">{{ coin }} isn't set up yet{{ staff ? '. Add a vault in Wealth → Settings.' : '. Your adviser will tell you when it is.' }}</p>
        <div v-else-if="addr" class="rc">
          <div class="qw"><div class="qr" role="img" :aria-label="'QR code for ' + addr" v-html="qr" /><span class="ql" :class="coin">{{ coin === 'USDT' ? '₮' : '$' }}</span></div>
          <div class="ad">
            <div class="skv"><span>Network</span><b>{{ netName(vault?.network ?? '') }}</b></div>
            <div class="skv"><span>{{ staff ? 'Their address' : 'Your address' }}</span></div>
            <div class="ab"><code><i v-for="(g, k) in groups(addr)" :key="k">{{ g }}</i></code><button class="btn sm cp" type="button" @click="copy"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M16 8V4H4v12h4" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>{{ copied ? 'Copied' : 'Copy' }}</button></div>
            <ol class="how"><li><b>1</b>Copy the address or scan the code</li><li><b>2</b>Send {{ coin }} from your exchange or wallet, choosing <strong>{{ netName(vault?.network ?? '') }}</strong></li><li><b>3</b>It shows here once the network confirms it, usually within minutes</li></ol>
            <button v-if="!staff && !ownName" class="lk" type="button" :disabled="!!busy" @click="showAddress(true)">{{ busy === 'stable_address' ? 'Creating…' : 'Use a new address' }}</button>
          </div>
        </div>
        <div v-else class="emp box"><span class="ei"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICON.down" /></span>
          <b>{{ staff ? 'No address yet' : 'Get your own ' + coin + ' address on ' + cap(vault?.network ?? '') }}</b><span>{{ staff ? 'The client creates one from their portal.' : 'It\'s yours to keep. Anything sent to it lands in your balance.' }}</span>
          <button v-if="!staff" class="btn sm" type="button" :disabled="!!busy" @click="showAddress(false)">{{ busy === 'stable_address' ? 'Creating…' : 'Show my address' }}</button></div>
        <p v-if="vault" class="warn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" /><path d="M12 10v4M12 17h.01" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg><span>Send only <b>{{ coin }} on {{ netName(vault.network) }}</b> to this address. Other coins or networks are lost and can't be recovered.</span></p>
      </section>

      <!-- Invest: pay for trading from this coin -->
      <section v-if="mode === 'trade'" class="pn">
        <h3>Use {{ coin }} for trading</h3>
        <p class="mut">Move {{ coin }} into your trading account to buy stocks, ETFs or crypto. 1 {{ coin }} = $1{{ data?.trade?.fee ? ', less a ' + data.trade.fee + '% fee' : '' }}.</p>
        <TradeFund :api="api" :trade="data!.trade" :only="coin" :preview="preview" :title="false" @done="refresh()" />
      </section>

      <!-- Send -->
      <section v-else-if="mode === 'send' && st.deposits" class="pn">
        <h3>Send {{ coin }}</h3>
        <p class="lbl">To a saved address</p>
        <button v-for="a in saved" :key="a.id" type="button" class="sa" :class="{ on: pick === a.id, off: !ready(a.usable_from) }" :disabled="!ready(a.usable_from) || staff" @click="pick = a.id">
          <span class="lo">{{ ini(a.label) }}</span><span class="sn"><b>{{ a.label ?? 'Saved address' }}</b><em>{{ a.asset }} · {{ cap(a.network) }} · {{ short(a.address) }}</em></span>
          <span class="tag" :class="ready(a.usable_from) ? 'up' : 'wn'">{{ ready(a.usable_from) ? 'Ready' : 'Usable from ' + new Date(a.usable_from).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) }}</span>
          <span v-if="!staff" class="rm" role="button" tabindex="0" aria-label="Remove" @click.stop="removeAddress(a.id)">×</span>
        </button>
        <p v-if="!saved.length" class="mut">{{ staff ? 'No saved addresses for ' + coin + '.' : 'No saved addresses for ' + coin + ' yet. Add one below; it can be used after ' + st.hold_hours + ' hours.' }}</p>
        <div v-if="!staff && saved.length" class="amt"><label class="ib"><input v-model="amount" type="number" min="1" step="any" placeholder="Amount" aria-label="Amount"><b>{{ coin }}</b></label><span class="mut">Available {{ num(avail) }}</span><button class="btn sm" type="button" :disabled="!!busy || !pick || !Number(amount) || Number(amount) > avail" @click="send">{{ busy === 'stable_withdraw' ? 'Sending…' : 'Review and send' }}</button></div>
        <template v-if="st.daily"><div class="lim"><span>Today {{ num(usedToday, 0) }} of {{ num(st.daily, 0) }} {{ staff ? '' : coin }}</span><span>{{ ownName ? 'Sends go as soon as you confirm' : 'Sends are approved by our custodian before they go' }}</span></div><div class="bar"><i :style="{ width: Math.min(100, (usedToday / st.daily) * 100) + '%' }" /></div></template>
        <template v-if="!staff">
          <p class="mut"><button class="lk" type="button" @click="add.open = !add.open">{{ add.open ? 'Close' : '+ Add a withdrawal address' }}</button> · needs your authenticator code; usable after {{ st.hold_hours }} hours</p>
          <div v-if="add.open" class="addf">
            <label>Network<select v-model="add.network"><option v-for="n in nets(coin)" :key="n.id" :value="n.network">{{ coin }} · {{ cap(n.network) }}</option></select></label>
            <label>Name<input v-model="add.label" maxlength="60" placeholder="e.g. My Ledger"></label>
            <label class="w2">Address<input v-model="add.address" placeholder="Paste it, then check every character" autocomplete="off" spellcheck="false"></label>
            <label>Authenticator code<input v-model="add.code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 digits"></label>
            <div class="sv"><button class="btn sm" type="button" :disabled="!!busy || !add.network || !add.address || add.code.length !== 6" @click="saveAddress">{{ busy === 'stable_allow_add' ? 'Saving…' : 'Save address' }}</button></div>
            <p class="mut w2">You'll get an alert when an address is added. If it wasn't you, contact us at once.</p>
          </div>
        </template>
      </section>

      <!-- Convert -->
      <section v-else-if="mode === 'conv'" class="pn">
        <h3>Convert</h3>
        <p class="cvn">Naira from your naira account buys {{ coin }} through our exchange partner. To turn {{ coin }} into naira, use Cash out.</p>
        <div class="amt"><label class="ib"><input v-model="cv.amount" type="number" min="1" step="any" placeholder="Amount" aria-label="Amount" @input="cv.quote = null"><b>{{ cv.dir === 'buy' ? 'NGN' : coin }}</b></label><button class="btn secondary sm" type="button" :disabled="!!busy || !Number(cv.amount)" @click="quote">{{ busy === 'stable_quote' ? 'Getting price…' : 'Get price' }}</button></div>
        <div v-if="cv.quote" class="qt"><span>You pay <b>{{ cv.quote.pay.toLocaleString('en-US') }} {{ cv.dir === 'buy' ? 'NGN' : coin }}</b> and get <b>{{ cv.quote.get.toLocaleString('en-US', { maximumFractionDigits: 4 }) }} {{ cv.dir === 'buy' ? coin : 'NGN' }}</b> · rate {{ cv.quote.rate.toLocaleString('en-US') }}</span>
          <span class="mut">{{ left ? 'Price held for ' + left + 's' : 'Price expired; get a new one' }}</span><button class="btn sm" type="button" :disabled="!!busy || !left" @click="convert">{{ busy === 'stable_convert' ? 'Converting…' : 'Convert' }}</button></div>
      </section>

      <NairaRails v-if="mode === 'naira' && data?.ng" :api="api" :coin="coin" :ng="data.ng" :balance="st.balances?.[coin] ?? 0" :preview="preview" @changed="refresh()" />
      <BridgeCard v-if="data?.bridge" :api="api" :b="data.bridge" :staff="staff" :preview="preview" @changed="refresh()" />
      <BitgoCard v-if="data?.caas" :api="api" :c="data.caas" :usd="Number(st?.balances?.USD ?? 0)" :usdc="Number(st?.balances?.USDC ?? 0)" :staff="staff" :preview="preview" @changed="refresh()" />
      <section class="pn">
        <h3>Activity</h3>
        <div v-for="r in rows" :key="r.t.id" class="ar">
          <span class="ai" :class="r.icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" v-html="ICON[r.icon]" /></span>
          <span class="at"><b>{{ r.title }}</b><em>{{ day(r.t.created_at) }}<template v-if="r.sub"> · {{ r.sub }}</template></em></span>
          <span class="aa"><b :class="{ pos: !r.out }">{{ r.out ? '−' : '+' }}{{ num(Number(r.t.amount)) }} {{ r.t.currency }}</b><em v-if="r.st[0]" class="sx" :class="r.st[1]">{{ r.st[0] }}</em>
            <template v-if="staff && r.t.status === 'requested' && r.t.detail?.cashout && !r.t.detail?.busha"><button class="lk" type="button" :disabled="!!busy" @click="act('ng_send', { txn_id: r.t.id }, '/api/wm/wallet').then((x) => x && (ok = 'Sent to Busha; the naira goes to their bank once it arrives.'))">Cash out via Busha</button> · <button class="lk red" type="button" :disabled="!!busy" @click="act('reject', { txn_id: r.t.id }, '/api/wm/wallet')">Reject</button></template><template v-if="staff && r.t.status === 'requested' && r.t.detail?.trade && !r.t.detail?.journal"><button class="lk" type="button" :disabled="!!busy" @click="act('trade_send', { txn_id: r.t.id }, '/api/wm/wallet').then((x) => x && (ok = 'Moved to their trading account.'))">Move to trading</button> · <button class="lk red" type="button" :disabled="!!busy" @click="act('reject', { txn_id: r.t.id }, '/api/wm/wallet')">Reject</button></template><template v-if="staff && r.t.status === 'requested' && r.t.detail?.crypto && !r.t.detail?.bitgo"><button class="lk" type="button" :disabled="!!busy" @click="act('stable_send', { txn_id: r.t.id }, '/api/wm/wallet').then((x) => x && (ok = 'Sent to BitGo; it now waits for approval there.'))">Send via BitGo</button> · <button class="lk red" type="button" :disabled="!!busy" @click="act('reject', { txn_id: r.t.id }, '/api/wm/wallet')">Reject</button></template></span>
        </div>
        <div v-if="!rows.length" class="emp"><span class="ei"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" v-html="ICON.flow" /></span><b>No stablecoin activity yet</b><span>Deposits, sends and conversions show here.</span></div>
      </section>
    </template>
    <p v-if="data?.disclosure" class="disc">{{ data.disclosure }}</p>
  </div>
</template>
<style scoped>
.sw { display: flex; flex-direction: column; gap: 12px; }
.pn { background: #fff; border: 1px solid var(--c-rule); padding: 20px 22px; display: flex; flex-direction: column; gap: 12px; } .pn h3 { margin: 0; font-size: 15.5px; }
.mut { color: var(--c-muted); font-size: 12.5px; margin: 0; } .error { color: var(--c-danger); margin: 0; } .okm { color: var(--c-ok); margin: 0; }
.hd { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; } .lb { display: block; font-size: 12.5px; color: var(--c-muted); } .big { display: block; font-size: 30px; font-weight: 600; letter-spacing: -.02em; margin: 2px 0; font-variant-numeric: tabular-nums; }
.seg { display: flex; border: 1px solid var(--c-rule-strong); } .seg button { font: inherit; font-size: 13.5px; padding: 8px 18px; background: #fff; border: 0; cursor: pointer; color: var(--c-ink); } .seg button.on { background: var(--c-navy); color: #fff; }
.coins { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.cn { border: 1px solid var(--c-rule-strong); padding: 16px; display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; gap: 14px; align-items: center; background: #fff; font: inherit; text-align: left; cursor: pointer; } .cn.on { border-color: #9dbfdc; background: #f7fafd; }
.ti { width: 44px; height: 44px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 700; font-size: 18px; background: var(--c-blue-deep); } .ti.USDC { background: var(--c-blue); }
.nm { min-width: 0; } .cn b { display: block; font-size: 15px; } .cn em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .r { text-align: right; } .r b { font-size: 20px; font-variant-numeric: tabular-nums; }
.chips { display: flex; gap: 8px; flex-wrap: wrap; } .chip { border: 1px solid var(--c-rule-strong); padding: 8px 12px; font: inherit; font-size: 13px; background: #fff; cursor: pointer; } .chip.on { border-color: #9dbfdc; background: #f5f8fb; }
.rc { display: grid; grid-template-columns: 188px minmax(0, 1fr); gap: 24px; align-items: start; }
.qw { position: relative; width: 188px; height: 188px; padding: 8px; border: 1px solid var(--c-rule); background: #fff; } .qr { width: 100%; height: 100%; }
.ql { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 34px; height: 34px; border-radius: 50%; border: 3px solid #fff; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 15px; background: var(--c-blue-deep); } .ql.USDC { background: var(--c-blue); } .qr :deep(svg) { width: 100%; height: 100%; display: block; }
.ad { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.skv { display: flex; gap: 10px; align-items: baseline; font-size: 12.5px; } .skv span { color: var(--c-muted); min-width: 0; } .skv b { font-weight: 600; font-size: 13px; }
.ab { display: flex; align-items: stretch; border: 1px solid var(--c-rule-strong); } .ab code { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 2px 8px; font-family: ui-monospace, Menlo, monospace; font-size: 14.5px; padding: 11px 12px; color: var(--c-ink); }
.ab code i { font-style: normal; } .cp { display: inline-flex; align-items: center; gap: 6px; border: 0; border-left: 1px solid var(--c-rule-strong); } .cp svg { width: 14px; height: 14px; }
.how { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; font-size: 13px; color: var(--c-ink-soft); }
.how li { display: flex; gap: 10px; align-items: baseline; } .how li b { width: 20px; height: 20px; border-radius: 50%; background: #eef4fa; color: var(--c-blue-deep); font-size: 11px; display: inline-grid; place-items: center; flex: none; } .how strong { font-weight: 600; color: var(--c-ink); }
.lk { align-self: flex-start; background: none; border: 0; padding: 0; margin-top: 4px; color: var(--c-blue-deep); font: inherit; font-size: 12.5px; cursor: pointer; } .lk:disabled { opacity: .5; }
.tr { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--c-muted); margin-top: 2px; } .tr svg { width: 15px; height: 15px; color: #2e7d4f; flex: none; } .tr i { font-style: normal; margin: 0 2px; }
.nm small { font-size: 12.5px; font-weight: 400; color: var(--c-muted); margin-left: 4px; } .np { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 5px; } .np i { font-style: normal; font-size: 11.5px; color: var(--c-ink-soft); background: var(--c-paper-2); padding: 2px 7px; } .np i.ns { color: var(--c-muted); }
.row { display: flex; gap: 8px; flex-wrap: wrap; }
.warn { display: flex; gap: 8px; align-items: flex-start; color: var(--c-ink-soft); font-size: 12.5px; margin: 16px 0 0; padding-top: 14px; border-top: 1px solid var(--c-rule); } .warn svg { width: 16px; height: 16px; color: #b7791f; flex: none; margin-top: 1px; } .warn b { color: var(--c-ink); }
.lbl { font-size: 12px; color: var(--c-muted); margin: 0; }
.sa { display: grid; grid-template-columns: 36px minmax(0, 1fr) auto auto; gap: 12px; align-items: center; padding: 10px; border: 1px solid transparent; border-top-color: var(--c-rule); background: #fff; font: inherit; text-align: left; cursor: pointer; } .sa.on { border-color: #9dbfdc; background: #f7fafd; } .sa:disabled { cursor: default; }
.lo { width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; background: #e6eef6; color: var(--c-blue-deep); font-size: 12px; font-weight: 600; }
.sn { min-width: 0; } .sn b { display: block; font-size: 14px; } .sn em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); font-family: ui-monospace, Menlo, monospace; }
.rm { color: var(--c-muted); font-size: 18px; padding: 0 4px; cursor: pointer; } .rm:hover { color: var(--c-danger); }
.tag { font-size: 11.5px; padding: 2px 8px; background: var(--c-paper-2); white-space: nowrap; } .tag.up { background: #e6eef6; color: var(--c-blue-deep); } .tag.wn { background: #fff6e6; color: #7a4a06; }
.amt { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; } .ib { display: flex; align-items: center; border: 1px solid var(--c-rule-strong); padding: 0 12px; background: #fff; min-width: 240px; }
.ib input { border: 0; font: inherit; font-size: 15px; padding: 10px 0; flex: 1; outline: none; min-width: 0; } .ib b { font-size: 13px; }
.lim { display: flex; justify-content: space-between; gap: 12px; font-size: 12px; color: var(--c-muted); flex-wrap: wrap; } .bar { height: 5px; background: var(--c-paper-2); margin-top: -6px; } .bar i { display: block; height: 100%; background: var(--c-blue-deep); }
.lk { background: none; border: 0; padding: 0; font: inherit; font-size: 13px; color: var(--c-blue-deep); cursor: pointer; } .lk.red { color: var(--c-danger); }
.addf { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 14px; background: #fafaf8; } .addf label { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: var(--c-muted); } .addf .w2 { grid-column: 1 / -1; }
.addf input, .addf select { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--c-rule-strong); background: #fff; } .sv { display: flex; align-items: flex-end; }
.qt { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; padding: 12px 14px; background: #f5f8fb; font-size: 13.5px; }
.ar { display: grid; grid-template-columns: 38px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 10px 0; border-top: 1px solid var(--c-rule); }
.ai { width: 38px; height: 38px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: var(--c-paper-2); color: var(--c-ink-soft); } .ai svg { width: 17px; height: 17px; } .ai.down { background: #e6eef6; color: var(--c-blue-deep); } .ai.swap { background: #eef3f8; color: var(--c-blue); }
.at { min-width: 0; } .at b { display: block; font-size: 14px; } .at em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aa { text-align: right; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; } .aa b { font-size: 14px; font-variant-numeric: tabular-nums; white-space: nowrap; } .aa b.pos { color: var(--c-blue-deep); }
.sx { font-style: normal; font-size: 11px; padding: 1px 6px; } .sx.wn { background: #fff6e6; color: #7a4a06; } .sx.bad { background: #fdecea; color: var(--c-danger); }
.emp { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 18px 0; text-align: center; color: var(--c-muted); font-size: 12.5px; } .emp b { color: var(--c-ink); font-size: 14px; } .emp.box { border: 1px solid var(--c-rule-strong); padding: 28px; }
.ei { width: 46px; height: 46px; border-radius: 50%; background: var(--c-paper-2); display: flex; align-items: center; justify-content: center; color: var(--c-ink-soft); } .ei svg { width: 20px; height: 20px; }
@media (max-width: 760px) { .coins, .rc, .addf { grid-template-columns: 1fr; } .qw { margin: 0 auto; } .seg { width: 100%; } .seg button { flex: 1; padding: 8px 6px; } .sa { grid-template-columns: 36px minmax(0, 1fr) auto; } .sa .tag { display: none; } }
.disc { margin: 4px 0 0; font-size: 11.5px; color: var(--c-muted); line-height: 1.5; }
.cvn { margin: 0 0 10px; font-size: 12.5px; color: var(--c-muted); }
</style>
