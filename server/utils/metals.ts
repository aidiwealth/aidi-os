// Precious metals in Investments & AUM. Value (conservative, counted in NAV): melt value, ounces × today's spot price,
// updated by itself from the live gold and silver prices. Management value: what APMEX shows (its current price, which
// carries the premium on graded coins). Cost: what was paid. APMEX Citadel "Holdings" reports (PDF) are read into one
// line per product.
const last = new Map<string, number>()
export async function revalueSpotHoldings(force = false): Promise<number> {
  const org = (await currentOrg())?.id ?? ''
  if (!force && Date.now() - (last.get(org) ?? 0) < 15 * 60e3) return 0
  last.set(org, Date.now())
  const p = await metalPrices().catch(() => null)
  const gold = p?.gold?.price ?? null, silver = p?.silver?.price ?? null
  if (!gold && !silver) return 0
  const r = await db().query(`UPDATE wealth.holdings SET current_value = round((meta->>'ounces')::numeric * CASE meta->>'metal' WHEN 'silver' THEN $2::numeric ELSE $1::numeric END, 2),
      as_of = current_date, meta = meta || jsonb_build_object('spot', CASE meta->>'metal' WHEN 'silver' THEN $2::numeric ELSE $1::numeric END), updated_at = now()
    WHERE category = 'precious_metals' AND meta->>'valuation' = 'spot' AND (meta->>'ounces') IS NOT NULL AND coalesce(meta->>'metal', 'gold') IN ('gold', 'silver')
      AND CASE meta->>'metal' WHEN 'silver' THEN $2::numeric ELSE $1::numeric END IS NOT NULL AND status = 'active'`, [gold, silver])
  return r.rowCount ?? 0
}

export interface ApmexRow { product: string; metal: 'gold' | 'silver' | 'platinum' | 'palladium'; qty: number; ounces: number; cost: number; value: number }
// Rows of the "Asset Holdings By Product" table; a product name that wraps onto two lines is joined back together.
export function parseApmex(text: string): { rows: ApmexRow[]; as_of: string | null; holder: string | null } {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  // The account holder: the report's first line (its name, before "Asset Allocation" or the totals).
  const holder = lines.find((l) => !/^---|Page \d|Asset|Total|^\$/i.test(l))?.slice(0, 120) ?? null
  const rows: ApmexRow[] = []
  const money = (s: string) => Number(s.replace(/[$,]/g, ''))
  const re = /^(.*?)\s*(Gold|Silver|Platinum|Palladium)\s+([\d.,]+)\s+([\d.,]+)\s*oz\s+(\$[\d,]+\.\d{2})\s+(\$[\d,]+\.\d{2})$/i
  let inTable = false, pending: string[] = []
  for (const l of lines) {
    if (/^Product Name/i.test(l)) { inTable = true; pending = []; continue }
    if (!inTable) continue
    const m = l.match(re)
    if (m) {
      const product = [...pending, m[1]!.trim()].join(' ').replace(/\s+/g, ' ').trim()
      rows.push({ product: product.slice(0, 200), metal: m[2]!.toLowerCase() as ApmexRow['metal'], qty: Number(m[3]!.replace(/,/g, '')), ounces: Number(m[4]!.replace(/,/g, '')), cost: money(m[5]!), value: money(m[6]!) })
      pending = []
    } else if (/^(As of|Page \d|---|\d{1,2}\/\d{1,2}\/\d{4})/i.test(l)) pending = []
    else {
      // The wrapped end of the last product's name (left open with a bracket or a comma, or the next line is a bracket).
      const prev = rows[rows.length - 1], open = prev ? (prev.product.match(/\(/g)?.length ?? 0) > (prev.product.match(/\)/g)?.length ?? 0) || /,$/.test(prev.product) || /^\(/.test(l) : false
      if (prev && !pending.length && open) prev.product = (prev.product + ' ' + l).replace(/\s+/g, ' ').trim().slice(0, 200)
      else pending.push(l)
    }
  }
  const d = text.match(/As of\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i)
  return { rows, as_of: d ? d[3] + '-' + d[1]!.padStart(2, '0') + '-' + d[2]!.padStart(2, '0') : null, holder }
}

// One line per product, each with its own owner (a company or a wealth client: one coin can be a client's while the
// rest are the family's). Lines are keyed by the APMEX account holder and the product, so the next report updates them
// whoever owns them; products no longer in that account's report are marked sold.
export type ApmexOwner = { entity_id: string | null; wm_client_id: string | null }
export async function saveApmex(rows: (ApmexRow & { owner: ApmexOwner })[], asOf: string | null, holder: string | null) {
  const p = await metalPrices().catch(() => null)
  const spot: Record<string, number | null> = { gold: p?.gold?.price ?? null, silver: p?.silver?.price ?? null }
  const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120)
  const acct = 'apmex:' + slug(holder ?? 'account') + ':'
  const clients = new Map<string, { name: string; house: boolean; entity_id: string | null } | undefined>()
  const keys: string[] = []
  for (const r of rows) {
    const o = r.owner
    if (o.wm_client_id && !clients.has(o.wm_client_id)) clients.set(o.wm_client_id, (await db().query<{ name: string; house: boolean; entity_id: string | null }>('SELECT name, house, entity_id FROM wm.clients WHERE id = $1', [o.wm_client_id])).rows[0])
    const client = o.wm_client_id ? clients.get(o.wm_client_id) : undefined
    const section = client ? (client.house ? 'wealth' : 'client') : 'family'
    const key = acct + slug(r.product)
    keys.push(key)
    const sp = spot[r.metal] ?? null, melt = sp ? Math.round(sp * r.ounces * 100) / 100 : r.value
    const meta = { metal: r.metal, ounces: r.ounces, units: r.qty, product: r.product, valuation: sp ? 'spot' : 'statement', mgmt_value: r.value, apmex_value: r.value, apmex_as_of: asOf, apmex_holder: holder, spot: sp, source: 'apmex' }
    const per = r.ounces / (r.qty || 1), name = r.product + ' (' + r.qty + ' × ' + (per < 1 ? String(Number(per.toFixed(2))) : String(Math.round(per * 100) / 100)) + ' oz)'
    const vals = [client?.entity_id ?? o.entity_id, client?.name ?? null, o.wm_client_id, section, name.slice(0, 200), r.cost, melt, asOf, JSON.stringify(meta), !client || client.house]
    const have = (await db().query<{ id: string }>('SELECT id FROM wealth.holdings WHERE import_key = $1', [key])).rows[0]
    if (have) await db().query("UPDATE wealth.holdings SET entity_id = $2, client_name = $3, wm_client_id = $4, section = $5, name = $6, cost = $7, current_value = $8, as_of = coalesce($9::date, current_date), meta = meta || $10::jsonb, in_nav = $11, status = 'active', updated_at = now() WHERE id = $1", [have.id, ...vals])
    else await db().query("INSERT INTO wealth.holdings (entity_id, client_name, wm_client_id, section, name, cost, current_value, as_of, meta, in_nav, category, platform, currency, status, notes, in_aum, import_key) VALUES ($1,$2,$3,$4,$5,$6,$7,coalesce($8::date, current_date),$9,$10,'precious_metals','APMEX Citadel','USD','active',$11,true,$12)",
      [...vals, 'From the APMEX holdings report. Value is melt value (ounces × spot), updated daily; the management value is APMEX\'s price.', key])
  }
  const sold = await db().query("UPDATE wealth.holdings SET status = 'sold', current_value = 0, updated_at = now() WHERE import_key LIKE $1 AND NOT (import_key = ANY($2)) AND status = 'active'", [acct + '%', keys])
  return { saved: rows.length, sold: sold.rowCount ?? 0 }
}
