// Read a sheet of past Wi-Fi guests (CSV or Excel, up to 5 MB) and return the rows for review before adding them
// (rentals admins). Nothing is saved here.
export default defineEventHandler(async (event) => {
  const user = await requireRole(event, 'gp', 'team')
  if (!isRentalAdmin(user.roles)) throw apiError('forbidden', 'Only an admin can import guests.', 403)
  await rateLimit('wifi_parse', user.userId, 30, 60 * 60 * 1000)
  const f = (await readMultipartFormData(event))?.find((p) => p.name === 'file' && p.filename)
  if (!f) throw apiError('invalid', 'Choose a CSV or Excel file.')
  if (!/\.(csv|xlsx|txt)$/i.test(f.filename!)) throw apiError('bad_type', 'Use a CSV or Excel (.xlsx) file.')
  if (f.data.length > 5 * 1024 * 1024) throw apiError('too_large', 'The file can be up to 5 MB.', 413)
  try { return await parseWifiGuestSheet(f.data, f.filename!) }
  catch { throw apiError('unreadable', 'That file could not be read. Save it as .xlsx or CSV and try again.') }
})
