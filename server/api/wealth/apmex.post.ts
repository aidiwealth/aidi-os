// Upload an APMEX holdings report (PDF, "Asset Holdings By Product"): one line per product in Investments & AUM, each
// with its owner (a company or a wealth client; one product can belong to a client and the rest to the family), with
// cost, ounces, melt value and APMEX's value. ?preview=1 reads only (and says who owned each product last time).
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'admin', 'gp')
  const parts = await readMultipartFormData(event)
  const f = parts?.find((p) => p.name === 'file'), field = (n: string) => parts?.find((p) => p.name === n)?.data.toString('utf8').trim() ?? ''
  if (!f?.data?.length) throw apiError('invalid', 'Choose the APMEX report (PDF).')
  if (f.data.length > 5e6) throw apiError('invalid', 'The file is over 5 MB.')
  if (f.data.subarray(0, 5).toString('latin1') !== '%PDF-') throw apiError('invalid', 'That is not a PDF. Download the holdings report from APMEX as PDF.')
  const text = await docText(Buffer.from(f.data), 'application/pdf', f.filename ?? 'apmex.pdf')
  const { rows, as_of, holder } = parseApmex(text ?? '')
  if (!rows.length) throw apiError('invalid', 'No holdings found. Upload the APMEX "Holdings As Of" report (Asset Holdings By Product).')
  if (getQuery(event).preview) {
    // Who owned each product at the last upload, to start from.
    const prev = (await db().query<{ product: string; entity_id: string | null; wm_client_id: string | null }>("SELECT meta->>'product' AS product, entity_id, wm_client_id FROM wealth.holdings WHERE meta->>'source' = 'apmex' AND status = 'active'")).rows
    return { rows: rows.map((r) => { const p = prev.find((x) => x.product === r.product); return { ...r, owner: p ? (p.wm_client_id ? 'c:' + p.wm_client_id : p.entity_id ? 'e:' + p.entity_id : '') : '' } }), as_of, holder }
  }
  const owners = z.record(z.string(), z.string()).safeParse(JSON.parse(field('owners') || '{}'))
  if (!owners.success) throw apiError('invalid', 'Choose who owns each product.')
  const uuid = /^[0-9a-f-]{36}$/, seen = new Map<string, boolean>()
  const check = async (v: string) => {
    if (seen.has(v)) return seen.get(v)!
    const [k, id] = v.split(':')
    let ok = false
    if (k === 'e' && uuid.test(id ?? '')) { const t = (await db().query<{ hidden: boolean }>('SELECT hidden FROM core.entities WHERE id = $1', [id])).rows[0]; ok = !!t && (!t.hidden || user.roles.includes('admin')) }
    if (k === 'c' && uuid.test(id ?? '')) ok = !!(await db().query('SELECT 1 FROM wm.clients WHERE id = $1', [id])).rowCount
    seen.set(v, ok); return ok
  }
  const out = []
  for (const r of rows) {
    const v = owners.data[r.product] ?? ''
    if (!(await check(v))) throw apiError('invalid', 'Choose who owns ' + r.product + '.')
    const [k, id] = v.split(':')
    out.push({ ...r, owner: { entity_id: k === 'e' ? id! : null, wm_client_id: k === 'c' ? id! : null } })
  }
  const res = await saveApmex(out, as_of, holder)
  await audit({ event, actorUserId: user.userId, action: 'wealth.apmex_upload', objectType: 'holding', objectId: undefined, detail: { products: rows.length, as_of, holder } })
  return { ...res, as_of }
})
