// Finvry console: check the Nomba connection (signs in and reads the parent account's balance).
export default defineEventHandler(async (event) => {
  await requirePlatform(event)
  if (!nombaReady()) return { ok: false, message: 'Nomba keys are not set on the server.' }
  try { const b = await nombaBalance(); return { ok: true, message: 'Connected (' + (nombaLive() ? 'live' : 'sandbox') + '). Balance: ₦' + (b?.amount ?? 0).toLocaleString('en-US') + '.' } }
  catch (e) { return { ok: false, message: (e as { data?: { error?: { message?: string } }; message?: string }).data?.error?.message ?? (e as Error).message } }
})
