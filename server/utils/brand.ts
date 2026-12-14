// Two products on one platform. The address decides the sign-in experience (app.theaidigroup.com = Aidi OS,
// app.joinaidi.com = the Aidi client portal, business.joinaidi.com and app.finvry.com = Aidi Business); a workspace's
// own brand decides its emails and links, so scheduled emails and public links carry the right name and address.
// Aidi Business (key 'finvry' in code, formerly Finvry) keeps the Finvry name on app.finvry.com and in emails until
// NUXT_PUBLIC_AIDI_BUSINESS=on; on joinaidi.com addresses it is always Aidi Business.
import type { H3Event } from 'h3'
import { useEvent } from 'nitropack/runtime'

export type BrandKey = 'aidi' | 'finvry'
export interface Brand { key: BrandKey; name: string; url: string; from: string; logoHtml: string; footerHtml: string; smallprint: string }
const NAVY = '#0c1a2e', BLUE = '#1c547d', SOFT = '#4a4a4a', RULE = '#e7e5e0'

export function brands(): Record<BrandKey, Brand> {
  const c = useRuntimeConfig()
  const serif = "font-family:'Cormorant Garamond',Georgia,'Times New Roman',serif;"
  return {
    aidi: {
      key: 'aidi', name: 'Aidi', url: c.public.appBaseUrl, from: 'Aidi <' + ((c.emailFrom as string).match(/<([^>]+)>/)?.[1] ?? c.emailFrom) + '>',
      logoHtml: `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="vertical-align:middle;"><img src="${c.public.appBaseUrl}/brand/aidi-wordmark.png" alt="Aidi" width="61" height="24" style="display:block;width:61px;height:24px;"></td><td style="vertical-align:middle;padding:0 12px;"><div style="width:1px;height:20px;background:${RULE};"></div></td><td style="vertical-align:middle;${serif}font-style:italic;font-size:19px;color:${NAVY};">OS</td></tr></table>`,
      footerHtml: `<p style="margin:0 0 4px;color:${SOFT};font-size:12.5px;line-height:1.5;">The Aidi Group · Internal back office</p><p style="margin:0;font-size:12px;line-height:1.6;"><a href="https://theaidigroup.com" style="color:${BLUE};text-decoration:none;">theaidigroup.com</a></p>`,
      smallprint: "You're receiving this because you have access to Aidi. © The Aidi Group"
    },
    finvry: businessRenamed() ? {
      key: 'finvry', name: 'Aidi Business', url: String(c.public.businessBaseUrl), from: (c.emailFromBusiness as string) || 'Aidi Business <' + ((c.emailFrom as string).match(/<([^>]+)>/)?.[1] ?? c.emailFrom) + '>',
      logoHtml: `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="vertical-align:middle;"><img src="${c.public.businessBaseUrl}/brand/aidi-wordmark.png" alt="Aidi" width="61" height="24" style="display:block;width:61px;height:24px;"></td><td style="vertical-align:middle;padding:0 12px;"><div style="width:1px;height:20px;background:${RULE};"></div></td><td style="vertical-align:middle;${serif}font-style:italic;font-size:19px;color:${NAVY};">Business</td></tr></table>`,
      footerHtml: `<p style="margin:0 0 4px;color:${SOFT};font-size:12.5px;line-height:1.5;">Aidi Business · provided by Aidi Wealth LLC (US) and Aidi Technology Limited (Nigeria)</p><p style="margin:0;font-size:12px;line-height:1.6;"><a href="https://joinaidi.com" style="color:${BLUE};text-decoration:none;">joinaidi.com</a></p>`,
      smallprint: "You're receiving this because you have access to Aidi Business."
    } : {
      key: 'finvry', name: 'Finvry', url: c.public.finvryBaseUrl, from: c.emailFromFinvry || c.emailFrom,
      logoHtml: `<img src="${c.public.finvryBaseUrl}/brand/finvry-logo-email.png" width="116" height="30" alt="Finvry" style="display:block;border:0;height:30px;width:116px;">`,
      footerHtml: `<p style="margin:0 0 4px;color:${SOFT};font-size:12.5px;line-height:1.5;">Finvry · The OS for every founder</p><p style="margin:0;font-size:12px;line-height:1.6;"><a href="https://finvry.com" style="color:${BLUE};text-decoration:none;">finvry.com</a></p>`,
      smallprint: "You're receiving this because you have access to Finvry."
    }
  }
}

// Where Aidi clients use their portal (app.joinaidi.com); staff stay on the Aidi OS address.
export function clientUrl(): string { return String(useRuntimeConfig().public.clientBaseUrl || '') || brands().aidi.url }

function evOf(event?: H3Event): H3Event | undefined { if (event) return event; try { return useEvent() } catch { return undefined } }
function hostOf(e?: H3Event): string { return e ? (getRequestHost(e, { xForwardedHost: true }) || '') : '' }
// business.joinaidi.com: Aidi Business. app.joinaidi.com: the Aidi client portal.
export function bizHost(event?: H3Event): boolean { return /^business\.joinaidi\./i.test(hostOf(evOf(event))) }
export function portalHost(event?: H3Event): boolean { const h = hostOf(evOf(event)); return /joinaidi/i.test(h) && !/^business\./i.test(h) }
// Whether the business product goes by "Aidi Business" (always on joinaidi.com addresses; everywhere once switched on).
export function businessRenamed(event?: H3Event): boolean { return useRuntimeConfig().public.aidiBusiness === 'on' || /joinaidi/i.test(hostOf(evOf(event))) }
export function businessName(event?: H3Event): string { return businessRenamed(event) ? 'Aidi Business' : 'Finvry' }

export function hostBrand(event?: H3Event): BrandKey {
  const force = useRuntimeConfig().public.forceBrand
  if (force === 'finvry' || force === 'aidi') return force
  const host = hostOf(evOf(event))
  return /finvry/i.test(host) || /^business\.joinaidi\./i.test(host) ? 'finvry' : 'aidi'
}

// The workspace's brand when acting for one, else the address's.
export async function resolveBrand(): Promise<BrandKey> {
  if (currentOrgId()) {
    const org = await currentOrg()
    if (org) return org.settings.brand === 'aidi' ? 'aidi' : 'finvry'
  }
  return hostBrand()
}
export async function appUrl(): Promise<string> { return brands()[await resolveBrand()].url }
