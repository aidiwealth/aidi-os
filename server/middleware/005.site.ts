// Aidi Business's website on business.joinaidi.com (it used to be joinaidi.com/business). Visitors get the website at
// the root; signed-in people get their dashboard there. The other website pages are open to everyone. Pages are in
// server/assets/site; styles, scripts and images in public/site. /partners is a page of the app, so the partner
// programme page is /partner-program/.
const PAGES: Record<string, string> = {
  '/': 'index', '/founders': 'founders', '/startups-raising': 'startups-raising', '/finance-teams': 'finance-teams',
  '/pricing': 'pricing', '/partner-program': 'partners', '/money': 'money'
}
// The website runs its own inline scripts, Google fonts, the Cloudflare check on its forms and videos from R2.
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; media-src 'self' https://*.r2.dev; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"

export default defineEventHandler(async (event) => {
  if (!['GET', 'HEAD'].includes(event.method) || !bizHost(event)) return
  const path = (event.path.split('?')[0] || '/').replace(/\/+$/, '') || '/'
  const name = PAGES[path]
  if (!name) return
  if (path === '/' && await readSession(event).catch(() => null)) return // signed in: the dashboard
  const raw = await useStorage('assets:server').getItemRaw('site/' + name + '.html')
  if (!raw) return
  const html = typeof raw === 'string' ? raw : new TextDecoder().decode(raw as Uint8Array)
  // The website is public and meant to be found, unlike the app.
  setResponseHeaders(event, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': path === '/' ? 'private, no-cache' : 'public, max-age=300', vary: 'Cookie',
    'content-security-policy': CSP, 'x-robots-tag': 'index, follow', 'referrer-policy': 'strict-origin-when-cross-origin'
  })
  return html
})
