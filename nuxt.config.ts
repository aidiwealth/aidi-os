// Aidi OS — internal back office for The Aidi Group. Never indexed; separate from Aidi (joinaidi.com).
export default defineNuxtConfig({
  compatibilityDate: '2025-01-01',
  devtools: { enabled: false },
  ssr: true,
  experimental: { appManifest: false },
  // Route return types are not generated: with this many API routes, typed fetch inference exceeds TypeScript's depth
  // limit. Every call site states its response type explicitly instead.
  nitro: { experimental: { asyncContext: true }, hooks: { 'types:extend'(types) { types.routes = {} } } },
  typescript: { strict: true, typeCheck: false },
  css: [
    '@fontsource/cormorant-garamond/400.css',
    '@fontsource/cormorant-garamond/500.css',
    '@fontsource/instrument-sans/400.css',
    '@fontsource/instrument-sans/500.css',
    '@fontsource/instrument-sans/600.css',
    '~/assets/css/tokens.css',
    '~/assets/css/app.css'
  ],
  runtimeConfig: {
    // Server-only secrets: set in App Platform, never in code
    // Aidi Haven guest Wi-Fi (aidihaven.com/freewifi): NUXT_HAVEN_WIFI_NAME, NUXT_HAVEN_WIFI_PASSWORD, and optionally
    // NUXT_HAVEN_SLACK_WEBHOOK (the Haven channel's incoming webhook; else the Aidi OS channel).
    havenWifiName: '', havenWifiPassword: '', havenSlackWebhook: '',
    databaseUrl: '',
    databaseCa: '',
    anthropicApiKey: '',
    jwtSecret: '',
    cronSecret: '',
    plaidClientId: '', plaidSecret: '', plaidEnv: 'sandbox', plaidRedirectUri: '',
    premblyApiKey: '',
    premblyAppId: '',
    premblyBaseUrl: '', quickbooksEnv: '', quickbooksClientSecret: '', quickbooksClientId: '', bushaWebhookSecret: '', juicywayApiKey: '', juicywayEnv: '', juicywayBusinessId: '', bushaBaseUrl: '', bushaApiKey: '', bushaSecretKey: '', bushaEnv: '', bitgoAccessToken: '', bitgoCaasOrgId: '', bitgoExpressUrl: '', bitgoCaasPassphrase: '', bitgoCaasEncryptionCode: '', alpacaFirmAccountId: '', bridgeApiKey: '', bridgeEnv: '', bitgoEnv: '', bitgoWebhookSecret: '', nombaClientId: '', nombaClientSecret: '', nombaAccountId: '', nombaEnv: '', nombaWebhookKey: '', alpacaBaseUrl: '', alpacaClientSecret: '', alpacaClientId: '', secUserAgent: '', aiModelMarkets: 'claude-sonnet-5-5',
    creditchekSecretKey: '', usBureauEnabled: '', opencorporatesToken: '', inboundEmailToken: '', supportInbox: 'support@finvry.com',
    defaultOrgSlug: 'the-aidi-group', // public pitch form without ?org= goes here
    r2AccountId: '',
    r2AccessKeyId: '',
    r2SecretAccessKey: '',
    r2Bucket: 'aidi-os-documents',
    r2Endpoint: '',
    turnstileSecret: '',
    // Sites allowed to send Turnstile tokens; siteverify rejects a token solved anywhere else (set NUXT_TURNSTILE_HOSTNAMES to change).
    turnstileHostnames: 'app.theaidigroup.com,app.finvry.com,finvry.com,www.finvry.com,aidiventures.com,www.aidiventures.com',
    anthropicBaseUrl: 'https://api.anthropic.com',
    aiModelPitchScreen: 'claude-haiku-4-5-20251001',
    aiModelAnalyst: '', // the AI analyst chat; empty uses Claude Haiku (set NUXT_AI_MODEL_ANALYST for a larger model)
    aiModelSheets: '', // reading complex workbooks; empty uses aiModelPitchScreen (set NUXT_AI_MODEL_SHEETS for a larger model)
    pitchNotifyTo: '',
    pitchAllowedOrigins: 'https://aidiventures.com,https://www.aidiventures.com',
    resendApiKey: '',
    resendWebhookSecret: '', // signing secret of the email service's delivery webhook (whsec_…)
    emailFrom: 'Aidi OS <notifications@notifications.theaidigroup.com>',
    emailFromFinvry: '', // Finvry sender once notifications.finvry.com is verified
    emailFromBusiness: '', // Aidi Business sender (for example "Aidi Business <hello@joinaidi.com>"); else the main sender's address
    stripeSecretKey: '', stripeWebhookSecret: '', paystackSecretKey: '',
    public: { appName: 'Aidi OS', appBaseUrl: 'https://app.theaidigroup.com', finvryBaseUrl: 'https://app.finvry.com', clientBaseUrl: 'https://app.joinaidi.com', businessBaseUrl: 'https://business.joinaidi.com', businessSupport: 'support@joinaidi.com', forceBrand: '', aidiBusiness: '', turnstileSiteKey: '' }
  },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'Aidi OS',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'robots', content: 'noindex, nofollow' },
        { name: 'theme-color', content: '#0c1a2e' }
      ]
    }
  },
  // Sales and Marketing were removed from Finvry: old links land on the dashboard.
  routeRules: { '/sales': { redirect: '/' }, '/marketing': { redirect: '/' } },
  $production: {
    routeRules: {
      '/**': {
        headers: {
          'Content-Security-Policy': "default-src 'self'; script-src 'self' https://cdn.plaid.com https://challenges.cloudflare.com; frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://www.loom.com https://challenges.cloudflare.com https://cdn.plaid.com https://*.plaid.com https://www.google.com https://maps.google.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://pub-f138f42d66b748108ebf7432c7314665.r2.dev https://a0.muscache.com https://i.ytimg.com https://img.youtube.com https://i.vimeocdn.com https://cdn.loom.com; font-src 'self' data:; connect-src 'self' https://*.plaid.com https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests",
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
          'X-Frame-Options': 'DENY',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
          'X-Robots-Tag': 'noindex, nofollow',
          'Cross-Origin-Opener-Policy': 'same-origin',
          'X-Permitted-Cross-Domain-Policies': 'none'
        }
      },
      // Client wealth data is never kept by browsers or proxies.
      '/api/w/**': { headers: { 'Cache-Control': 'private, no-store' } },
      '/api/wm/**': { headers: { 'Cache-Control': 'private, no-store' } },
      '/api/public/wr/**': { headers: { 'Cache-Control': 'private, no-store' } },
      '/api/public/wv/**': { headers: { 'Cache-Control': 'private, no-store' } }
    }
  }
})
