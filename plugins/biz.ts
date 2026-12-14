// The business product's name for this address, as $biz in templates: "Aidi Business", or "Finvry" on app.finvry.com
// (and app.theaidigroup.com) until NUXT_PUBLIC_AIDI_BUSINESS=on.
export default defineNuxtPlugin(() => ({ provide: { biz: isBizRenamed(useRequestURL().host) ? 'Aidi Business' : 'Finvry' } }))
