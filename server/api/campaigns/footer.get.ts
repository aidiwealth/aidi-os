// The links in every campaign's footer (small website, X and LinkedIn icons). Unset ones are left out.
export default defineEventHandler(async (event) => {
  await requireCampaigns(event)
  const s = ((await currentOrg())?.settings ?? {}) as Record<string, unknown>
  const v = (s.campaign_social ?? {}) as { website?: string; x?: string; linkedin?: string }
  return { website: v.website ?? '', x: v.x ?? '', linkedin: v.linkedin ?? '' }
})
