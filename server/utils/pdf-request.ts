// Turn what is on screen into a proper PDF: { kind: 'doc', title, company, md } or { kind: 'invoice', id }.
// An invoice is rebuilt from a stored invoice the caller may open. Brand, issuer and payment details come from that
// record. The Aidi mark is used only for a wealth invoice when this session's workspace is Aidi-branded and owns it.
// Service invoices and Finvry subscription invoices stay Finvry. Other documents are unchanged.
import { z } from 'zod'
import { invoiceForPdf } from '~/utils/pdfDownload'
import type { InvoicePdf } from './invoice-pdf'
const S = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('doc'), title: z.string().trim().min(1).max(200), company: z.string().trim().max(200).default(''), md: z.string().max(300000), filename: z.string().max(150).optional(), style: z.enum(['memo']).optional() }),
  z.object({ kind: z.literal('invoice'), filename: z.string().max(150).optional(), id: z.string().uuid() })])
type PdfEvent = Parameters<typeof readBody>[0]
// Aidi OS workspaces: branded Aidi, or the internal plan (same rule as the session's aidi workspace check).
function aidiBranded(org: { id: string; plan_code: string; settings: { brand?: string } } | null, ownerId: string, sessionOrgId: string | null): boolean {
  return !!org && !!sessionOrgId && org.id === sessionOrgId && org.id === ownerId && (org.settings.brand === 'aidi' || org.plan_code === 'internal')
}
function deskRole(roles: string[]): boolean { return roles.includes('admin') || roles.some((r) => r === 'team' || r === 'gp' || r === 'services') }
function wealthRole(roles: string[]): boolean { return roles.includes('admin') || roles.some((r) => r === 'team' || r === 'gp') }
// Issuer, payment text and brand are taken from the stored invoice. Request fields of those names are not read.
async function storedInvoicePdf(event: PdfEvent, id: string): Promise<{ pdf: InvoicePdf; ownerId: string }> {
  const user = await requireUser(event)
  const org = await currentOrg()
  if (deskRole(user.roles) && user.orgId) {
    const cs = await loadCsInvoice(id)
    if (cs && cs.organization_id === user.orgId) {
      const pdf = invoiceForPdf({ ...cs } as Record<string, any>) as unknown as InvoicePdf
      return { pdf: { ...pdf, brand: 'finvry', footer: pdf.footer ?? null }, ownerId: cs.organization_id }
    }
  }
  if (wealthRole(user.roles) && user.orgId) {
    const fee = (await db().query<{ organization_id: string }>('SELECT organization_id FROM wm.fees WHERE id = $1', [id])).rows[0]
    if (fee && fee.organization_id === user.orgId) {
      // Wealth invoices are Aidi documents. Do not draw that mark for any other workspace.
      if (!aidiBranded(org, fee.organization_id, user.orgId)) throw apiError('not_found', 'Invoice not found', 404)
      const view = await wmInvoiceView(id)
      if (!view) throw apiError('not_found', 'Invoice not found', 404)
      const pdf = invoiceForPdf({ ...view.invoice } as Record<string, any>) as unknown as InvoicePdf
      return { pdf: { ...pdf, brand: 'aidi', footer: null }, ownerId: fee.organization_id }
    }
  }
  const bill = await loadInvoice(id)
  if (bill) {
    const staff = user.platform && hostBrand(event) === 'aidi'
    const ownAdmin = user.orgId === bill.organization_id && user.roles.includes('admin')
    if ((staff || ownAdmin) && (staff || bill.status !== 'draft')) {
      const pdf = invoiceForPdf({ ...bill } as Record<string, any>, { ...(await billingSettings()) } as Record<string, any>) as unknown as InvoicePdf
      return { pdf: { ...pdf, brand: 'finvry', footer: pdf.footer ?? null }, ownerId: bill.organization_id }
    }
  }
  throw apiError('not_found', 'Invoice not found', 404)
}
export async function renderPdfRequest(event: PdfEvent, only?: 'doc' | 'invoice') {
  const b = S.safeParse(await readBody(event))
  if (!b.success || (only && b.data.kind !== only)) throw apiError('invalid', 'Could not build the PDF.')
  const d = b.data
  let bytes: Uint8Array, label: string
  if (d.kind === 'doc') {
    bytes = d.style === 'memo' ? await legalPdf((await currentOrg())?.name || d.company || d.title, [{ title: d.title, md: d.md }], { style: 'memo' }) : await legalPdf(d.company || d.title, [{ title: d.title, md: d.md }])
    label = d.title
  } else {
    const { pdf: inv, ownerId } = await storedInvoicePdf(event, d.id)
    const user = await requireUser(event), org = await currentOrg()
    if (inv.brand === 'aidi' && !aidiBranded(org, ownerId, user.orgId)) throw apiError('not_found', 'Invoice not found', 404)
    const brand = inv.brand === 'aidi' ? 'aidi' as const : 'finvry' as const
    bytes = await invoicePdf({ ...inv, brand, footer: brand === 'finvry' ? inv.footer ?? null : null })
    label = 'Invoice ' + inv.number
  }
  const name = (d.filename || label).replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 120) || 'document'
  setHeader(event, 'content-type', 'application/pdf'); setHeader(event, 'cache-control', 'no-store'); setHeader(event, 'content-disposition', 'attachment; filename="' + name + '.pdf"')
  return Buffer.from(bytes)
}
