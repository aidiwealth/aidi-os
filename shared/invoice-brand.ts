// How Aidi Business (formerly Finvry) invoices present the seller. As Finvry: the Finvry logo, "A product of The Aidi Group"
// beneath it, and finvry.com contact details only (never an Aidi name or domain). Once renamed (renamed = true): the
// Aidi mark with "Business", the operating company, and the seller's own contact details. The legal line at the bottom
// is editable in Services settings; {year} becomes the current year, and older wording that names the other brand is
// replaced by this one's default line.
export const FINVRY_TAGLINE = 'A product of The Aidi Group'
export const BUSINESS_TAGLINE = 'Aidi Business · Aidi Wealth LLC'
export const DEFAULT_LEGAL_FOOTER = '© {year} Finvry, a product of The Aidi Group. All rights reserved. finvry.com'
export const BUSINESS_LEGAL_FOOTER = '© {year} Aidi Wealth LLC. All rights reserved. joinaidi.com'
export const bizTagline = (renamed = false) => (renamed ? BUSINESS_TAGLINE : FINVRY_TAGLINE)
export function legalFooter(text: string | null | undefined, renamed = false): string {
  const t = renamed ? (text == null || /finvry|tagroup/i.test(text) ? BUSINESS_LEGAL_FOOTER : text) : (text == null || /aidi/i.test(text) ? DEFAULT_LEGAL_FOOTER : text)
  return t.replace(/\{year\}/g, String(new Date().getUTCFullYear())).trim()
}
// A contact email for a Finvry invoice: kept when it is a finvry.com address, otherwise billing@finvry.com.
export function finvryEmail(email: string | null | undefined, renamed = false): string {
  const e = String(email ?? '').trim()
  if (renamed) return e && !/finvry\.com$/i.test(e) ? e : 'billing@theaidigroup.com'
  return /@([a-z0-9-]+\.)*finvry\.com$/i.test(e) ? e : 'billing@finvry.com'
}
// Address lines without any Aidi name in them (the seller's legal name is not shown on Finvry invoices).
export function finvryAddress(address: string | null | undefined, renamed = false): string {
  if (renamed) return String(address ?? '').trim()
  return String(address ?? '').split(/\n/).filter((l) => !/aidi/i.test(l)).join('\n').trim()
}
