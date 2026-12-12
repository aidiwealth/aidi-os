// POST /api/public/haven/wifi (OPTIONS answers the browser's CORS preflight, so this file takes every method).
// Aidi Haven guest Wi-Fi (aidihaven.com/freewifi and its copies; the site is static, so this is its server): a guest
// leaves their name, email and phone, which are saved in the rentals workspace (Rental & Real Estate → Wi-Fi guests)
// and posted to Slack, and the Wi-Fi name and password come back.
// The Wi-Fi details and the Slack webhook are server-only settings (never in the site's code or repository); guest
// text is escaped so it cannot ping the channel or fake a link; 5 sign-ins per address per 10 minutes.
import { z } from 'zod'
const ORIGINS = ['https://aidihaven.com', 'https://www.aidihaven.com', 'http://localhost:3000']
const Body = z.object({
  name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).refine((v) => v.replace(/\D/g, '').length >= 7), page: z.enum(['freewifi', 'freewifi2', 'wifi2']).default('freewifi'),
  // The form's optional tickbox: the guest agrees to news and offers from Aidi Haven by email.
  consent: z.boolean().default(false)
})
// Plain text only: no Slack markup, links, mentions or line breaks.
const plain = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[<>&*_~`|]/g, '').replace(/@(channel|here|everyone)\b/gi, '$1').replace(/\s+/g, ' ').trim().slice(0, 120)
export default defineEventHandler(async (event) => {
  if (handleCors(event, { origin: ORIGINS, methods: ['POST', 'OPTIONS'], allowHeaders: ['content-type'] })) return
  if (event.method !== 'POST') throw apiError('method_not_allowed', 'Use POST', 405)
  await rateLimit('haven_wifi', clientIp(event), 5, 10 * 60_000)
  const b = Body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw apiError('invalid', 'Please enter your full name, a valid email and a phone number.')
  const cfg = useRuntimeConfig()
  const name = String(cfg.havenWifiName || ''), password = String(cfg.havenWifiPassword || '')
  if (!name || !password) throw apiError('unavailable', 'Wi-Fi details are not available right now. Please message your host.', 503)
  const d = b.data
  const ts = new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' })
  const fields: [string, string][] = [['Name', plain(d.name)], ['Email', plain(d.email)], ['Phone', plain(d.phone)], ['Time (PT)', ts], ['Page', 'aidihaven.com/' + d.page], ['Emails OK', d.consent ? 'Yes' : 'No']]
  // Kept for the team (indefinitely unless the workspace sets a retention period); a failure here never blocks Wi-Fi.
  try {
    const org = await rentalsOrgId()
    if (org) {
      await asPlatform(() => db().query('INSERT INTO rentals.wifi_signins (organization_id, name, email, phone, page, marketing_ok) VALUES ($1,$2,$3,$4,$5,$6)', [org, plain(d.name), plain(d.email).toLowerCase(), plain(d.phone), d.page, d.consent]))
      const s = (await asPlatform(() => db().query<{ settings: Record<string, unknown> }>('SELECT settings FROM core.organizations WHERE id = $1', [org]))).rows[0]?.settings
      if (Math.random() < 0.1) await pruneWifiSignins(org, wifiRetentionDays(s))
    }
  } catch (e) { console.error('[haven wifi] save', (e as Error).message) }
  const hook = String(cfg.havenSlackWebhook || '')
  if (hook && slackUrlOk(hook)) void postSlack(hook, '*New Wi-Fi sign-in*', fields).catch((e) => console.error('[haven wifi] slack', (e as Error).message))
  else slack('aidi.haven_wifi', 'New Aidi Haven Wi-Fi sign-in: ' + plain(d.name), fields)
  return { ssid: name, password }
})
