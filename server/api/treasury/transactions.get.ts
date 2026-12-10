// The ledger, newest first: filter by month, direction, category or text.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  await requireRole(event, 'admin', 'gp', 'family')
  const q = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional().catch(undefined), dir: z.enum(['in', 'out']).optional().catch(undefined), category: z.string().max(140).optional(), q: z.string().max(80).optional(), vendor: z.string().max(80).optional(), page: z.coerce.number().int().min(0).max(500).default(0) }).parse(getQuery(event))
  const sc = await forecastScope(event), main = await bankHomeEntityId(), rate = await rateTo(sc.currency)
  const r = await db().query<{ currency: string; amount: number } & Record<string, unknown>>(`SELECT id, to_char(txn_date, 'YYYY-MM-DD') AS date, description, vendor, vendor_key, direction, amount::float, currency, amount_base::float, base_currency, category, category_by, account_label, source, count(*) OVER ()::int AS total FROM banking.ledger
    WHERE ($1::text IS NULL OR to_char(txn_date, 'YYYY-MM') = $1) AND ($2::text IS NULL OR direction = $2) AND ($3::text IS NULL OR coalesce(category, '') = $3) AND ($4::text IS NULL OR description ILIKE '%' || $4 || '%' OR vendor ILIKE '%' || $4 || '%') AND ($5::text IS NULL OR vendor_key = $5) AND ($7::uuid IS NULL OR coalesce(entity_id, $8::uuid) = $7) AND NOT ($7::uuid IS NULL AND core.entity_hidden(coalesce(entity_id, $8::uuid)))
    ORDER BY txn_date DESC, created_at DESC LIMIT 100 OFFSET $6`, [q.month ?? null, q.dir ?? null, q.category || null, q.q || null, q.vendor || null, q.page * 100, sc.group ? null : sc.entity, main])
  // Each amount also in the currency of the view (the company's, or the group's reporting currency).
  const rows = []; for (const x of r.rows) rows.push({ ...x, amount_base: Math.round(x.amount * await rate(x.currency) * 100) / 100, base_currency: sc.currency })
  return { rows, total: (r.rows[0] as { total?: number } | undefined)?.total ?? 0 }
})
