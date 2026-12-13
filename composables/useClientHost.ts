// The Aidi Wealth client portal address (app.joinaidi.com): clients only, Aidi-branded, no family-office wording.
export function useClientHost(): boolean { return /joinaidi/i.test(useRequestURL().host) }
