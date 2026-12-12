// The audiences a campaign can go to, grouped by company, with how many people are in each.
export default defineEventHandler(async (event) => {
  const user = await requireCampaigns(event)
  return { audiences: await audienceList(!!user.platform) }
})
