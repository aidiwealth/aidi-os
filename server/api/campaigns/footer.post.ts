import { z } from 'zod'
const url = z.string().trim().max(300).refine((v) => !v || /^https:\/\/[^\s"'<>]+$/i.test(v), 'Use a full https:// link.')
export default defineEventHandler(async (event) => {
  await requireCampaigns(event)
  const b = z.object({ website: url, x: url, linkedin: url }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Use full https:// links.')
  await db().query("UPDATE core.organizations SET settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('campaign_social', $1::jsonb) WHERE id = core.current_org()", [JSON.stringify(b.data)])
  return { ok: true }
})
