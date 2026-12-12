// Save and publish (or unpublish) the investor page.
import { z } from 'zod'
const url = z.string().trim().max(500).refine((v) => v === '' || /^https?:\/\//i.test(v), 'Links must start with http:// or https://')
const Body = z.object({ slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,40}$/), published: z.boolean(), headline: z.string().trim().max(200).default(''), about: z.string().trim().max(60000).default(''),
  website: url.default(''), deck_url: url.default(''), contact_email: z.string().trim().max(254).default(''), metrics: z.array(z.string().max(70)).max(8), show_sectors: z.boolean().optional(), show_logo: z.boolean().optional(), show_cover: z.boolean().optional(), period_type: z.enum(['month', 'quarter', 'year']), logo_id: z.string().uuid().nullable().optional(), cover_id: z.string().uuid().nullable().optional(), board_id: z.string().uuid().nullable().optional(), deck_id: z.string().uuid().nullable().optional(), forecast_id: z.union([z.string().uuid(), z.literal('group')]).nullable().optional(), captable_id: z.string().uuid().nullable().optional(), captable_detail: z.enum(['summary', 'holders']).optional(), room: z.boolean().optional(), room_id: z.string().uuid().optional(), email_gate: z.boolean().optional(), cash_with_securities: z.boolean().optional() })
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'admin')
  const b = Body.safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', b.error.issues[0]?.message.includes('http') ? b.error.issues[0].message : 'Check the page address (letters, numbers and dashes) and the other fields.')
  const d = b.data
  const free = await onFreePlan()
  const metrics = d.metrics.filter(isMetricKey).filter((m) => metricOnPlan(m, free))
  if (RESERVED_HANDLES.has(d.slug)) throw apiError('taken', 'That page address is reserved. Try another.', 409)
  const taken = await asPlatform(() => db().query('SELECT 1 FROM financials.public_pages WHERE slug = $1 AND organization_id <> $2', [d.slug, currentOrgId()]))
  if (taken.rowCount) throw apiError('taken', 'That page address is taken. Try another.', 409)
  await db().query(`INSERT INTO financials.public_pages (slug, published, headline, about, website, deck_url, contact_email, metrics, period_type) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT (organization_id) DO UPDATE SET slug = $1, published = $2, headline = $3, about = $4, website = $5, deck_url = $6, contact_email = $7, metrics = $8, period_type = $9, updated_at = now()`,
    [d.slug, d.published, d.headline || null, d.about || null, d.website || null, d.deck_url || null, d.contact_email || null, metrics, d.period_type])
  if (d.show_sectors !== undefined) await db().query('UPDATE financials.public_pages SET show_sectors = $1', [d.show_sectors])
  if (d.show_logo !== undefined || d.show_cover !== undefined) await db().query('UPDATE financials.public_pages SET show_logo = coalesce($1, show_logo), show_cover = coalesce($2, show_cover)', [d.show_logo ?? null, d.show_cover ?? null])
  if (d.room !== undefined) {
    if (d.room && !(await enabledModules()).has('fundraising')) throw apiError('upgrade', 'The data room comes with the Startup plan.', 402)
    const cur = (await db().query<{ room_link_id: string | null }>('SELECT room_link_id FROM financials.public_pages LIMIT 1')).rows[0]?.room_link_id
    if (d.room) {
      // The button opens one data room only: the one chosen, else the current one, else the first.
      const old = cur ? (await db().query<{ room_id: string }>('SELECT room_id FROM fundraise.links WHERE id = $1', [cur])).rows[0] : undefined
      const rid = await roomId(d.room_id ?? old?.room_id)
      if (cur && old) await db().query('UPDATE fundraise.links SET revoked = false, expires_at = NULL, room_id = $2, file_ids = \'{}\' WHERE id = $1', [cur, rid])
      else {
        let slug = 'data-room', n = 1
        while ((await db().query('SELECT 1 FROM fundraise.links WHERE slug = $1', [slug])).rowCount) slug = 'data-room-' + (++n)
        const lid = (await one<{ id: string }>("INSERT INTO fundraise.links (name, file_ids, token_hash, require_email, allow_download, expires_at, created_by, slug, room_id) VALUES ('Investor page', '{}', $1, true, false, NULL, $2, $3, $4) RETURNING id", [sha256(randomToken()), user.userId, slug, rid])).id
        await db().query('UPDATE financials.public_pages SET room_link_id = $1', [lid])
      }
    } else if (cur) await db().query('UPDATE fundraise.links SET revoked = true WHERE id = $1', [cur])
  }
  if (d.deck_id !== undefined) await db().query('UPDATE financials.public_pages SET deck_id = $1', [d.deck_id && (await db().query('SELECT 1 FROM fundraise.decks WHERE id = $1 AND active', [d.deck_id])).rowCount ? d.deck_id : null])
  if (d.board_id !== undefined) await db().query('UPDATE financials.public_pages SET board_id = $1', [d.board_id && (await db().query('SELECT 1 FROM financials.boards WHERE id = $1', [d.board_id])).rowCount ? d.board_id : null])
  if (d.forecast_id !== undefined) {
    const grp = d.forecast_id === 'group' && (await enabledModules()).has('forecast') && (await custEntities()).length > 1
    const fid = d.forecast_id && d.forecast_id !== 'group' && (await enabledModules()).has('forecast') && (await db().query('SELECT 1 FROM financials.forecasts WHERE id = $1', [d.forecast_id])).rowCount ? d.forecast_id : null
    await db().query('UPDATE financials.public_pages SET forecast_id = $1, forecast_group = $2', [fid, grp])
  }
  if (d.captable_id !== undefined) await db().query('UPDATE financials.public_pages SET captable_id = $1', [d.captable_id && (await enabledModules()).has('equity') && (await db().query('SELECT 1 FROM equity.captables WHERE id = $1', [d.captable_id])).rowCount ? d.captable_id : null])
  if (d.captable_detail) await db().query('UPDATE financials.public_pages SET captable_detail = $1', [d.captable_detail])
  if (d.logo_id !== undefined || d.cover_id !== undefined) await db().query('UPDATE financials.public_pages SET logo_id = CASE WHEN $1 THEN $2::uuid ELSE logo_id END, cover_id = CASE WHEN $3 THEN $4::uuid ELSE cover_id END', [d.logo_id !== undefined, d.logo_id ?? null, d.cover_id !== undefined, d.cover_id ?? null])
  // Treasury bills with cash for investors (the same choice as on Financials; Financials itself always shows the bank balance).
  if (d.cash_with_securities !== undefined) await asPlatform(() => db().query("UPDATE core.organizations SET settings = settings || jsonb_build_object('investor_cash_with_securities', $2::boolean) WHERE id = $1", [currentOrgId(), d.cash_with_securities]))
  if (d.email_gate !== undefined) await db().query('UPDATE financials.public_pages SET email_gate = $1', [d.email_gate])
  memoClear(currentOrgId()!)
  await audit({ event, actorUserId: user.userId, action: d.published ? 'investor_page.publish' : 'investor_page.save', objectType: 'organization', objectId: currentOrgId()!, detail: { slug: d.slug } })
  return { ok: true, url: brands().finvry.url + '/c/' + d.slug }
})
