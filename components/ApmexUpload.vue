<script setup lang="ts">
// Precious metals from an APMEX holdings report: drop the PDF, check what was read, choose the owner, save. One line per
// product in Investments & AUM, valued at melt (ounces × today's spot, updated daily), with APMEX's price as the
// management value and what was paid as cost. Each product has its own owner (e.g. one coin a client's, the rest the
// family's). Uploading next month's report updates the same lines and remembers each product's owner.
const props = defineProps<{ entities: { id: string; name: string }[]; clients: { id: string; name: string }[] }>()
const emit = defineEmits<{ changed: [] }>()
interface Row { product: string; metal: string; qty: number; ounces: number; cost: number; value: number; owner: string }
const s = reactive({ open: false, file: null as File | null, rows: [] as Row[], as_of: null as string | null, holder: null as string | null, owner: '', busy: false, msg: '', ok: '' })
const err = (e: unknown, d: string) => (e as { data?: { error?: { message?: string } } }).data?.error?.message ?? d
const usd = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const tot = computed(() => ({ cost: s.rows.reduce((a, r) => a + r.cost, 0), value: s.rows.reduce((a, r) => a + r.value, 0), oz: s.rows.reduce((a, r) => a + r.ounces, 0) }))
function open() { Object.assign(s, { open: true, file: null, rows: [], as_of: null, busy: false, msg: '', ok: '' }); if (!s.owner) { const fam = props.clients.find((c) => /aidi family/i.test(c.name)); if (fam) s.owner = 'c:' + fam.id } }
async function read(e: Event) {
  const f = (e.target as HTMLInputElement | null)?.files?.[0]; if (!f) return
  s.file = f; s.rows = []; s.msg = ''; s.busy = true
  try { const fd = new FormData(); fd.append('file', f); const r = await $fetch<{ rows: Row[]; as_of: string | null; holder: string | null }>('/api/wealth/apmex', { method: 'POST', query: { preview: 1 }, body: fd }); s.rows = r.rows.map((x) => ({ ...x, owner: x.owner || s.owner })); s.as_of = r.as_of; s.holder = r.holder }
  catch (x) { s.msg = err(x, 'Could not read that report.') } finally { s.busy = false }
}
async function save() {
  const missing = s.rows.find((r) => !r.owner)
  if (!s.file || missing) { s.msg = missing ? 'Choose who owns ' + missing.product + '.' : 'Choose the report.'; return }
  s.busy = true; s.msg = ''
  try {
    const fd = new FormData(); fd.append('file', s.file); fd.append('owners', JSON.stringify(Object.fromEntries(s.rows.map((r) => [r.product, r.owner]))))
    const r = await $fetch<{ saved: number; sold: number }>('/api/wealth/apmex', { method: 'POST', body: fd })
    s.open = false; s.ok = r.saved + ' product' + (r.saved === 1 ? '' : 's') + ' saved from APMEX' + (r.sold ? '; ' + r.sold + ' no longer held, marked sold' : '') + '.'; emit('changed')
  } catch (x) { s.msg = err(x, 'Could not save.') } finally { s.busy = false }
}
</script>
<template>
  <div class="ap">
    <button class="btn secondary" type="button" @click="open">Upload APMEX report</button>
    <span v-if="s.ok" class="okm">{{ s.ok }}</span>
    <AppModal :open="s.open" wide title="Precious metals from APMEX" @close="s.open = false">
      <div class="fm">
        <p class="mut">Download "Holdings" from your APMEX account as PDF and drop it here. Each product becomes a line, valued at melt (ounces × today's spot, updated every day); APMEX's price is kept as the management value and what you paid as cost. Next month's report updates the same lines.</p>
        <DropZone accept=".pdf,application/pdf" :disabled="s.busy" :compact="!!s.rows.length" :label="s.busy && !s.rows.length ? 'Reading…' : s.file ? s.file.name : 'Drag and drop the APMEX report here'" :hint="s.file ? 'Drop or click to use another file' : 'or click to choose · PDF'" @change="read" />
        <template v-if="s.rows.length">
          <label class="fld"><span>Owner for all products <em>change any one below</em></span><select v-model="s.owner" @change="s.rows.forEach((r) => { r.owner = s.owner })"><option value="" disabled>Choose…</option><optgroup label="Wealth clients"><option v-for="c in props.clients" :key="c.id" :value="'c:' + c.id">{{ c.name }}</option></optgroup><optgroup label="Companies"><option v-for="e in props.entities" :key="e.id" :value="'e:' + e.id">{{ e.name }}</option></optgroup></select></label>
          <div class="tw"><table data-nosearch class="t"><thead><tr><th>Product</th><th class="n">Oz</th><th class="n">Cost</th><th class="n">APMEX value</th><th>Owner</th></tr></thead>
            <tbody><tr v-for="r in s.rows" :key="r.product"><td>{{ r.product }}<em>{{ r.metal.charAt(0).toUpperCase() + r.metal.slice(1) }} · {{ r.qty }} held</em></td><td class="n">{{ r.ounces }}</td><td class="n">{{ usd(r.cost) }}</td><td class="n">{{ usd(r.value) }}</td>
              <td><select v-model="r.owner" class="os" :aria-label="'Owner of ' + r.product"><option value="" disabled>Choose…</option><optgroup label="Wealth clients"><option v-for="c in props.clients" :key="c.id" :value="'c:' + c.id">{{ c.name }}</option></optgroup><optgroup label="Companies"><option v-for="e in props.entities" :key="e.id" :value="'e:' + e.id">{{ e.name }}</option></optgroup></select></td></tr>
              <tr class="tt"><td>Total{{ s.as_of ? ' · as of ' + s.as_of : '' }}</td><td class="n">{{ tot.oz }}</td><td class="n">{{ usd(tot.cost) }}</td><td class="n">{{ usd(tot.value) }}</td><td /></tr></tbody></table></div>
        </template>
        <p v-if="s.msg" class="error">{{ s.msg }}</p>
      </div>
      <template #foot><button class="btn secondary" type="button" @click="s.open = false">Cancel</button><button class="btn" type="button" :disabled="s.busy || !s.rows.length" @click="save">{{ s.busy && s.rows.length ? 'Saving…' : 'Save to Investments & AUM' }}</button></template>
    </AppModal>
  </div>
</template>
<style scoped>
.ap { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; } .okm { font-size: 13px; color: var(--c-blue-deep); }
.fm { display: grid; gap: 14px; } .mut { margin: 0; font-size: 13.5px; color: var(--c-muted); line-height: 1.5; }
.tw { overflow-x: auto; } .t { width: 100%; min-width: 560px; border-collapse: collapse; font-size: 13.5px; } .t th { text-align: left; font-size: 11.5px; font-weight: 500; text-transform: uppercase; letter-spacing: .04em; color: var(--c-muted); padding: 7px 8px; border-bottom: 1px solid var(--c-rule-strong); }
.t td { padding: 8px; border-bottom: 1px solid var(--c-line-soft); vertical-align: top; } .t td em { display: block; font-style: normal; font-size: 12px; color: var(--c-muted); } .n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; } .tt td { font-weight: 600; border-bottom: 0; }
.os { font: inherit; font-size: 13px; padding: 6px 8px; border: 1px solid var(--c-rule-strong); background: #fff; border-radius: 0; max-width: 180px; } .fld > span em { font-style: normal; font-weight: 400; color: var(--c-muted); margin-left: 6px; }
.fld { display: flex; flex-direction: column; gap: 6px; } .fld > span { font-size: 13px; font-weight: 500; color: var(--c-ink-soft); } .fld select { font: inherit; font-size: 14px; padding: 9px 10px; border: 1px solid var(--c-rule-strong); background: #fff; border-radius: 0; }
.error { margin: 0; color: var(--c-danger); font-size: 13px; }
</style>
