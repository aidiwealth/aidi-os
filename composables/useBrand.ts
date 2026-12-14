// Two products on one platform: Aidi (the client portal at app.joinaidi.com, and Aidi OS) and Aidi Business, formerly
// Finvry (key 'finvry' in code), at business.joinaidi.com and app.finvry.com. It is called "Aidi Business" on
// joinaidi.com addresses, and everywhere once NUXT_PUBLIC_AIDI_BUSINESS=on; until then app.finvry.com keeps the Finvry
// name and look.
export function isBizHost(host: string): boolean { return /^business\.joinaidi\./i.test(host) }
export function isPortalHost(host: string): boolean { return /joinaidi/i.test(host) && !isBizHost(host) }
export function isBizRenamed(host: string): boolean { return useRuntimeConfig().public.aidiBusiness === 'on' || /joinaidi/i.test(host) }
export function useBrand(): { key: 'aidi' | 'finvry'; name: string; lockup: boolean } {
  const force = useRuntimeConfig().public.forceBrand
  const host = useRequestURL().host
  const key = force === 'finvry' || force === 'aidi' ? force : (/finvry/i.test(host) || isBizHost(host) ? 'finvry' : 'aidi')
  const lockup = key === 'finvry' && isBizRenamed(host)
  return { key, name: key === 'finvry' ? (lockup ? 'Aidi Business' : 'Finvry') : 'Aidi', lockup }
}
