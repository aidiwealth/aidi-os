import { mdPlain, mdRender } from '../../shared/markdown'
// Transactional email through Resend. Fails loudly; never reports success it did not get.
export async function sendEmail(input: { to: string; subject: string; text: string; html: string; fromName?: string; fromEmail?: string; replyTo?: string; headers?: Record<string, string>; brand?: 'aidi' | 'finvry'; attachments?: { filename: string; content: Uint8Array }[] }): Promise<string | undefined> {
  const extra = { replyTo: input.replyTo, headers: input.headers, attachments: input.attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString('base64') })) }
  const { resendApiKey } = useRuntimeConfig()
  // Brand: the workspace's (or, before sign-in, the address's) name, logo, links and sender
  const b = brands()[input.brand ?? await resolveBrand()]
  const org = currentOrgId() ? await currentOrg() : null
  const firm = org?.settings.public_name || org?.name || b.name, orgName = org?.name || b.name
  const fill = (s: string): string => s.replaceAll('{{FIRM}}', firm).replaceAll('{{ORG}}', orgName).replaceAll('{{APP_URL}}', b.url).replaceAll('{{PRODUCT}}', b.name).replaceAll('{{BRAND_LOGO}}', b.logoHtml)
    .replaceAll('{{BRAND_FOOTER}}', b.footerHtml).replaceAll('{{BRAND_SMALLPRINT}}', b.smallprint)
  // The sender's name (and, for a workspace's own verified domain, its address) is kept through the fill.
  input = { to: input.to, subject: fill(input.subject), text: fill(input.text), html: fill(input.html), fromName: input.fromName, fromEmail: input.fromEmail }
  if (!resendApiKey) {
    if (!import.meta.dev) throw new Error('NUXT_RESEND_API_KEY is not set')
    console.warn('[email] dev mode, not sent:\n' + input.subject + '\n' + input.text)
    return
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + resendApiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: senderLine(input.fromName, input.fromEmail ?? (b.from.match(/<([^>]+)>/)?.[1] ?? b.from), b.from), to: [input.to], subject: input.subject, text: input.text, html: input.html, ...(extra.replyTo ? { reply_to: extra.replyTo } : {}), ...(extra.headers ? { headers: extra.headers } : {}), ...(extra.attachments?.length ? { attachments: extra.attachments } : {}) })
  })
  if (!res.ok) throw new Error('Resend ' + res.status + ': ' + (await res.text()).slice(0, 300))
  // The service's id for this email, for matching its delivery events.
  return ((await res.json().catch(() => null)) as { id?: string } | null)?.id
}

// The From line: a display name (quotes and line breaks removed) on the given address, or the brand's own line.
function senderLine(name: string | undefined, address: string, fallback: string) {
  const n = name?.replace(/["<>\\\r\n]/g, '').trim().slice(0, 80)
  const a = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(address) ? address : (fallback.match(/<([^>]+)>/)?.[1] ?? fallback)
  return n ? '"' + n + '" <' + a + '>' : a === (fallback.match(/<([^>]+)>/)?.[1] ?? fallback) ? fallback : a
}

const BRAND = {
  navy: '#0c1a2e', blue: '#1c547d', ink: '#1f1f1f', inkSoft: '#4a4a4a', inkMute: '#6b6b6b',
  paper: '#ffffff', paper2: '#f5f5f3', rule: '#e7e5e0', soft: '#eef4f9'
}
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))

// Email-safe shell: table layout and inline styles, mirroring the Aidi design (navy, Garamond headings, square corners)
function shell(inner: string, preheader: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:0;background:${BRAND.paper2};font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif;color:${BRAND.ink};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.paper2};padding:40px 16px;"><tr><td align="center">
  <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:${BRAND.paper};border:1px solid ${BRAND.rule};">
    <tr><td style="padding:28px 36px 0;">
      {{BRAND_LOGO}}
    </td></tr>
    <tr><td style="padding:26px 36px 34px;">${inner}</td></tr>
    <tr><td style="padding:20px 36px;border-top:1px solid ${BRAND.rule};background:${BRAND.paper2};">
      {{BRAND_FOOTER}}
    </td></tr>
  </table>
  <p style="max-width:520px;margin:16px auto 0;color:${BRAND.inkMute};font-size:11px;line-height:1.5;text-align:center;">{{BRAND_SMALLPRINT}}</p>
</td></tr></table></body></html>`
}
const h1 = (s: string): string => `<h1 style="font-family:'Cormorant Garamond',Georgia,'Times New Roman',serif;font-weight:400;font-size:28px;line-height:1.2;letter-spacing:-0.01em;margin:0 0 10px;color:${BRAND.navy};">${s}</h1>`
const para = (s: string): string => `<p style="color:${BRAND.inkSoft};font-size:15px;line-height:1.6;margin:0 0 18px;">${s}</p>`
const button = (label: string, href: string): string => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 8px;"><tr><td style="background:${BRAND.navy};"><a href="${href}" style="display:inline-block;padding:13px 26px;color:#fff;text-decoration:none;font-size:14px;font-weight:500;">${label}</a></td></tr></table>`
const divider = (): string => `<hr style="border:none;border-top:1px solid ${BRAND.rule};margin:22px 0;">`

export async function sendLoginEmail(to: string, magicLink: string, otp: string): Promise<void> {
  const text = 'Sign in to {{PRODUCT}}.\n\nSign-in link: ' + magicLink + '\n\nOr enter this code: ' + otp +
    '\n\nBoth expire in 10 minutes. If you did not try to sign in, ignore this email.'
  const html = shell(
    h1('Sign in to {{PRODUCT}}') +
    para('Use the button to sign in, or enter the code below on the sign-in screen. Both expire in 10 minutes.') +
    button('Sign in to {{PRODUCT}} →', magicLink) +
    `<p style="color:${BRAND.inkMute};font-size:13px;margin:24px 0 10px;">Or enter this code:</p>` +
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 6px;"><tr><td style="background:${BRAND.soft};border:1px solid ${BRAND.rule};padding:16px 26px;">` +
    `<span style="font-family:'SF Mono',Menlo,Consolas,monospace;font-size:32px;letter-spacing:0.32em;font-weight:600;color:${BRAND.navy};">${otp}</span></td></tr></table>` +
    divider() +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">If you didn't try to sign in, you can ignore this email. No one can get in without this code.</p>`,
    'Your {{PRODUCT}} code is ' + otp)
  await sendEmail({ to, subject: 'Your {{PRODUCT}} sign-in code', text, html })
}

const LABEL: Record<string, string> = { prioritise: 'Prioritise', review: 'Review', likely_pass: 'Likely pass' }

// To the partners: every new pitch, with the AI screening when it succeeded.
export async function sendPitchAlert(p: { pitchId: string; company: string; oneLiner: string; score: number | null; recommendation: string | null; summary: string[] }): Promise<void> {
  const to = (await orgNotifyEmails())
  if (!to.length) { console.warn('[email] NUXT_PITCH_NOTIFY_TO not set: no pitch alert sent for ' + p.pitchId); return }
  const link = '{{APP_URL}}' + '/deals/' + p.pitchId
  const head = p.score === null ? 'Screening failed — review by hand' : LABEL[p.recommendation ?? ''] + ' · ' + p.score + '/100'
  const lines = p.summary.map((s) => para(esc(s))).join('')
  const html = shell(
    `<p style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${BRAND.inkMute};margin:0 0 8px;">New pitch · ${esc(head)}</p>` +
    h1(esc(p.company)) + para(esc(p.oneLiner)) + lines + button('Open in {{PRODUCT}} →', link) + divider() +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">AI screening is advice only. A partner makes every decision.</p>`,
    'New pitch: ' + p.company)
  const text = 'New pitch: ' + p.company + '\n' + head + '\n\n' + p.oneLiner + '\n\n' + p.summary.join('\n') + '\n\n' + link
  for (const addr of to) await sendEmail({ to: addr, subject: 'New pitch: ' + p.company + ' (' + head + ')', text, html })
}

// To the founder: a short receipt, so a pitch never disappears into silence.
export async function sendPitchReceipt(to: string, name: string, company: string): Promise<void> {
  const first = esc(name.split(' ')[0] ?? name)
  const html = shell(
    h1('Thank you, ' + first) +
    para('We have received the pitch for <strong>' + esc(company) + '</strong>. A partner at {{FIRM}} reads every submission, and we will be in touch if there is a fit.') +
    para('If anything changes, such as a new deck or a funding update, let {{FIRM}} know through the website where you pitched.'),
    'We received your pitch')
  await sendEmail({ to, subject: 'We received your pitch — {{FIRM}}', text: 'Thank you, ' + first + '. We have received the pitch for ' + company + '. A partner at {{FIRM}} reads every submission, and we will be in touch if there is a fit.', html })
}

// Invitation to {{PRODUCT}}. Sign-in stays passwordless: they request a code at the sign-in page.
export async function sendInviteEmail(to: string, name: string, invitedBy: string): Promise<void> {
  const first = esc(name.split(' ')[0] ?? name)
  const link = '{{APP_URL}}' + '/login'
  const html = shell(
    h1('Welcome to {{PRODUCT}}, ' + first) +
    para('You have been given access to {{PRODUCT}} by ' + esc(invitedBy) + '.') +
    para('To sign in, open the link below and enter this email address. We will send you a one-time code; there is no password.') +
    button('Go to {{PRODUCT}} →', link) + divider() +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">If you were not expecting this, you can ignore this email.</p>`,
    'You have access to {{PRODUCT}}')
  await sendEmail({ to, subject: 'You have access to {{PRODUCT}}', text: 'Welcome to {{PRODUCT}}, ' + first + '. You have been given access by ' + invitedBy + '. Sign in at ' + link + ' with this email address; we will send you a one-time code.', html })
}

// To a founder: their personal link for the month's update. No login needed.
export async function sendReportRequest(to: string, founderName: string, company: string, monthLabel: string, link: string, fromName: string, cadence: 'monthly' | 'quarterly' = 'monthly'): Promise<void> {
  const first = esc(founderName.split(' ')[0] ?? founderName)
  const html = shell(
    h1('Your ' + esc(monthLabel) + ' update') +
    para('Hi ' + first + ', it is time for the ' + esc(company) + ' ' + cadence + ' update for {{FIRM}}. It takes about five minutes: type your key figures, or upload your spreadsheet and we will fill them in for you.') +
    para('You can save and come back to finish. The link is personal to you and works for ' + LINK_DAYS + ' days.') +
    button('Open your update →', link) + divider() +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">Sent by ${esc(fromName)} at {{FIRM}}. Please do not forward this link.</p>`,
    company + ' — ' + monthLabel + ' update')
  await sendEmail({ to, subject: company + ': your ' + monthLabel + ' update for {{FIRM}}', text: 'Hi ' + first + ', please complete the ' + company + ' ' + monthLabel + ' update for {{FIRM}}: ' + link + ' (works for ' + LINK_DAYS + ' days; you can save and continue).', html })
}

// To the partners: a founder has submitted their update.
export async function sendReportSubmittedAlert(companyId: string, company: string, monthLabel: string): Promise<void> {
  const to = (await orgNotifyEmails())
  if (!to.length) return
  const link = '{{APP_URL}}' + '/portfolio/' + companyId
  const html = shell(h1(esc(company) + ' sent their ' + esc(monthLabel) + ' update') + button('See it in {{PRODUCT}} →', link), company + ' update received')
  for (const addr of to) await sendEmail({ to: addr, subject: company + ': ' + monthLabel + ' update received', text: company + ' submitted their ' + monthLabel + ' update. ' + link, html })
}

// To a client: an update on their job, with their personal link.
// A team message to a client, written in the rich editor (Markdown; HTML in it is escaped), styled for email.
function jobBody(md: string): string {
  const c = 'color:' + BRAND.inkSoft + ';font-size:15px;line-height:1.6;'
  return '<div style="' + c + 'margin:0 0 18px;">' + mdRender(md.includes('\n\n') || /^\s*([-*]|\d+\.|#|>)\s/m.test(md) ? md : md.replace(/\n/g, '  \n'), { p: c + 'margin:0 0 12px', h1: 'font-size:18px;color:' + BRAND.ink + ';margin:16px 0 8px', h2: 'font-size:16px;color:' + BRAND.ink + ';margin:14px 0 6px', h3: 'font-size:15px;color:' + BRAND.ink + ';margin:12px 0 6px',
    ul: 'margin:0 0 12px;padding-left:22px', ol: 'margin:0 0 12px;padding-left:22px', li: c + 'margin:0 0 4px', quote: 'margin:0 0 12px;padding:2px 0 2px 14px;border-left:3px solid #d9d6cf;color:#555', a: 'color:#1c4f9c', code: 'font-family:Menlo,monospace;font-size:13px;background:#f1f0ec;padding:1px 4px' }) + '</div>'
}
export async function sendJobUpdate(to: string, contactName: string, jobTitle: string, headline: string, body: string, link: string): Promise<void> {
  const first = esc(contactName.split(' ')[0] ?? contactName)
  const html = shell(
    `<p style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${BRAND.inkMute};margin:0 0 8px;">${esc(jobTitle)}</p>` +
    h1(esc(headline)) + para('Hi ' + first + ',') + (body ? jobBody(body) : '') +
    button('Open your request →', link) + divider() +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">This link is personal to you. You can reply and upload documents there.</p>`,
    headline)
  await sendEmail({ to, subject: jobTitle + ': ' + headline, text: 'Hi ' + first + ',\n\n' + headline + (body ? '\n\n' + mdPlain(body) : '') + '\n\nOpen your request: ' + link, html })
}

// To the team: a client replied or uploaded something.
export async function sendJobClientActivity(ownerEmail: string | null, jobId: string, client: string, jobTitle: string, what: string, body: string): Promise<void> {
  const to = ownerEmail ? [ownerEmail] : (await orgNotifyEmails())
  if (!to.length) return
  const link = '{{APP_URL}}' + '/services/' + jobId
  const html = shell(h1(esc(client) + ' ' + esc(what)) + para(esc(jobTitle)) + (body ? jobBody(body) : '') + button('Open the job →', link), client + ' ' + what)
  for (const addr of to) await sendEmail({ to: addr, subject: client + ' ' + what + ' — ' + jobTitle, text: client + ' ' + what + '\n\n' + mdPlain(body) + '\n\n' + link, html })
}

// Compliance reminders: one email per person listing what is due soon or overdue.
export async function sendComplianceDigest(to: string, items: { id: string; title: string; entity: string; next_due: string; days_left: number; kind: string }[]): Promise<void> {
  const base = '{{APP_URL}}'
  const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  const rows = items.sort((a, b) => a.next_due.localeCompare(b.next_due)).map((i) =>
    `<tr><td style="padding:10px 0;border-bottom:1px solid ${BRAND.rule};"><a href="${base}/compliance/${i.id}" style="color:${BRAND.navy};font-weight:500;text-decoration:none;">${esc(i.title)}</a>` +
    `<div style="font-size:12.5px;color:${BRAND.inkMute};">${esc(i.entity)}</div></td>` +
    `<td style="padding:10px 0;border-bottom:1px solid ${BRAND.rule};text-align:right;white-space:nowrap;font-size:13px;color:${i.kind === 'overdue' ? '#b42318' : BRAND.inkSoft};">` +
    (i.kind === 'overdue' ? 'Overdue since ' + day(i.next_due) : 'Due ' + day(i.next_due) + (i.days_left === 0 ? ' (today)' : ' (' + i.days_left + ' days)')) + '</td></tr>').join('')
  const overdue = items.filter((i) => i.kind === 'overdue').length
  const html = shell(h1(overdue ? overdue + ' overdue, ' + (items.length - overdue) + ' due soon' : items.length + ' compliance item' + (items.length === 1 ? '' : 's') + ' due soon') +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 18px;">${rows}</table>` + button('Open the compliance calendar →', base + '/compliance'), 'Compliance reminders')
  const text = items.map((i) => '- ' + i.title + ' (' + i.entity + '): ' + (i.kind === 'overdue' ? 'OVERDUE since ' : 'due ') + i.next_due).join('\n') + '\n\n' + base + '/compliance'
  await sendEmail({ to, subject: (overdue ? 'Overdue: ' : 'Due soon: ') + items.length + ' compliance item' + (items.length === 1 ? '' : 's'), text, html })
}

// To a signatory: a resolution needs their approval.
export async function sendResolutionCirculated(to: string, name: string, resolutionId: string, title: string, entity: string, required: number): Promise<void> {
  const first = esc(name.split(' ')[0] ?? name)
  const link = '{{APP_URL}}' + '/governance/resolutions/' + resolutionId
  const html = shell(
    `<p style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${BRAND.inkMute};margin:0 0 8px;">${esc(entity)}</p>` +
    h1(esc(title)) + para('Hi ' + first + ', this has been circulated for your approval as a signatory of ' + esc(entity) + '. It needs ' + required + ' approval' + (required === 1 ? '' : 's') + '.') +
    button('Review and respond →', link), 'For your approval: ' + title)
  await sendEmail({ to, subject: 'For your approval: ' + title + ' (' + entity + ')', text: 'Hi ' + first + ', "' + title + '" for ' + entity + ' needs your approval: ' + link, html })
}

// Credit reminders to the partners: instalments due soon, loans in arrears, covenants due.
export async function sendCreditDigest(to: string, items: { line: string; link: string }[]): Promise<void> {
  const base = '{{APP_URL}}'
  const html = shell(h1(items.length + ' credit item' + (items.length === 1 ? '' : 's') + ' to look at') +
    items.map((i) => para('<a href="' + i.link + '" style="color:' + BRAND.navy + ';">' + esc(i.line) + '</a>')).join('') + button('Open Credit →', base + '/credit'), 'Credit reminders')
  await sendEmail({ to, subject: 'Credit: ' + items.length + ' item' + (items.length === 1 ? '' : 's') + ' due or late', text: items.map((i) => '- ' + i.line).join('\n') + '\n\n' + base + '/credit', html })
}

// An invoice to a customer's billing contact: line items, total, due date and how to pay.
export async function sendInvoiceEmail(inv: { number: string; customer: string; issue_date: string; due_date: string; currency: string; lines: { description: string; quantity: number; unit_amount: number; amount: number }[]; amount: string; bill_to: { name: string; email: string } },
  s: { issuer_name: string; issuer_address: string; issuer_email: string; payment_instructions: string }, opts: { payUrl?: string; reminder?: boolean; failedCharge?: boolean } = {}): Promise<void> {
  const money = (v: number | string) => new Intl.NumberFormat('en-US', { style: 'currency', currency: inv.currency }).format(Number(v))
  const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  const rows = inv.lines.map((l) => `<tr><td style="padding:8px 0;border-bottom:1px solid ${BRAND.rule};font-size:14px;">${esc(l.description)}${l.quantity !== 1 ? ' × ' + l.quantity : ''}</td><td style="padding:8px 0;border-bottom:1px solid ${BRAND.rule};text-align:right;font-size:14px;">${money(l.amount)}</td></tr>`).join('')
  const html = shell(
    `<p style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${BRAND.inkMute};margin:0 0 8px;">Invoice ${esc(inv.number)}</p>` +
    h1(money(inv.amount) + ' due ' + day(inv.due_date)) + para('Hi ' + esc(inv.bill_to.name.split(' ')[0] ?? inv.bill_to.name) + ', ' +
      (opts.failedCharge ? 'we could not charge your saved card for this invoice from ' + esc(s.issuer_name) + ' for ' + esc(inv.customer) + '. Please pay it below to keep your workspace active.'
        : opts.reminder ? 'a reminder that this invoice from ' + esc(s.issuer_name) + ' for ' + esc(inv.customer) + ' is now overdue.'
        : 'here is your invoice from ' + esc(s.issuer_name) + ' for ' + esc(inv.customer) + '.')) +
    (opts.payUrl ? button('Pay ' + money(inv.amount) + ' online →', opts.payUrl) : '') +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 6px;">${rows}<tr><td style="padding:10px 0;font-weight:600;">Total</td><td style="padding:10px 0;text-align:right;font-weight:600;">${money(inv.amount)}</td></tr></table>` +
    divider() + `<p style="font-size:13px;color:${BRAND.inkSoft};line-height:1.6;margin:0 0 12px;white-space:pre-wrap;"><strong>How to pay</strong><br>${esc(s.payment_instructions)}</p>` +
    `<p style="font-size:12.5px;color:${BRAND.inkMute};line-height:1.5;margin:0;">Issued ${day(inv.issue_date)} by ${esc(s.issuer_name)}${s.issuer_address ? ', ' + esc(s.issuer_address) : ''}. Admins can also view and print it in {{PRODUCT}} under Settings, Billing.${s.issuer_email ? ' Questions: ' + esc(s.issuer_email) : ''}</p>`,
    'Invoice ' + inv.number + ': ' + money(inv.amount))
  const text = 'Invoice ' + inv.number + ' from ' + s.issuer_name + ' for ' + inv.customer + '\n\n' + inv.lines.map((l) => '- ' + l.description + ': ' + money(l.amount)).join('\n') + '\nTotal: ' + money(inv.amount) + '\nDue: ' + day(inv.due_date) + '\n\nHow to pay:\n' + s.payment_instructions
  const subject = (opts.failedCharge ? 'Payment failed: ' : opts.reminder ? 'Reminder: ' : '') + 'Invoice ' + inv.number + ' from ' + s.issuer_name + ': ' + money(inv.amount)
  await sendEmail({ to: inv.bill_to.email, subject, text: text + (opts.payUrl ? '\n\nPay online: ' + opts.payUrl : ''), html })
}

// Receipt after an online payment.
export async function sendPaymentReceiptEmail(inv: { number: string; customer: string; currency: string; amount: string; bill_to: { name: string; email: string } }, issuer: string): Promise<void> {
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: inv.currency }).format(Number(inv.amount))
  const html = shell(h1('Payment received') + para('Thank you, ' + esc(inv.bill_to.name.split(' ')[0] ?? inv.bill_to.name) + '. We have received ' + money + ' for invoice ' + esc(inv.number) + ' (' + esc(inv.customer) + ').') +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">Admins can view the paid invoice in {{PRODUCT}} under Settings, Billing. Issued by ${esc(issuer)}.</p>`, 'Payment received for ' + inv.number)
  await sendEmail({ to: inv.bill_to.email, subject: 'Payment received: invoice ' + inv.number, text: 'We have received ' + money + ' for invoice ' + inv.number + '. Thank you.', html })
}

// Capital call or distribution notice to an LP.
export async function sendFundNoticeEmail(n: { to: string; lp: string; fund: string; kind: 'call' | 'distribution'; number: number; amount: number; currency: string; due: string; purpose: string | null; admin: string | null; adminUrl: string | null; portal: string }): Promise<void> {
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: n.currency }).format(n.amount)
  const day = new Date(n.due + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  const call = n.kind === 'call'
  const title = (call ? 'Capital call ' : 'Distribution ') + n.number + ': ' + n.fund
  const html = shell(
    `<p style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${BRAND.inkMute};margin:0 0 8px;">${esc(n.fund)}</p>` +
    h1(call ? money + ' due ' + day : money + ' to be paid on ' + day) +
    para('Dear ' + esc(n.lp) + ', ' + (call ? 'this is capital call ' + n.number + ' for your commitment to ' + esc(n.fund) + '.' : 'we are making distribution ' + n.number + ' from ' + esc(n.fund) + '. Your share is shown above.')) +
    (n.purpose ? para(esc(n.purpose)) : '') +
    (n.admin ? `<p style="font-size:13px;color:${BRAND.inkSoft};line-height:1.6;margin:0 0 14px;">${call ? 'Your official notice and payment details come from' : 'The payment is made by'} <strong>${esc(n.admin)}</strong>${n.adminUrl ? ` (<a href="${esc(n.adminUrl)}" style="color:${BRAND.blue};">open ${esc(n.admin)}</a>)` : ''}.</p>` : '') +
    button('View your investor portal →', n.portal) +
    `<p style="font-size:12.5px;color:${BRAND.inkMute};margin:0;">Sent by {{FIRM}}. Your portal shows your commitment, calls, distributions and fund performance.</p>`, title)
  await sendEmail({ to: n.to, subject: title, text: title + '\n\nAmount: ' + money + '\nDate: ' + day + (n.purpose ? '\n\n' + n.purpose : '') + (n.admin ? '\n\nOfficial notices, payments and statements: ' + n.admin + (n.adminUrl ? ' (' + n.adminUrl + ')' : '') : '') + '\n\nYour investor portal: ' + n.portal, html })
}

// Investor portal link for an LP.
export async function sendLpPortalEmail(to: string, name: string, link: string): Promise<void> {
  const html = shell(h1('Your investor portal') + para('Dear ' + esc(name) + ', here is your private link to see your commitments, capital calls, distributions and fund performance with {{FIRM}}.') +
    button('Open your investor portal →', link) + `<p style="font-size:12.5px;color:${BRAND.inkMute};margin:0;">The link is personal to you and expires in 180 days.</p>`, 'Your investor portal')
  await sendEmail({ to, subject: 'Your investor portal with {{FIRM}}', text: 'Your investor portal: ' + link, html })
}

// Introduction from a Finvry or Aidi OS user to a listed fund professional, with a copy to the user.
export async function sendIntroEmails(i: { pro: string; proEmail: string; firm: string | null; who: string; whoEmail: string; org: string; message: string }): Promise<void> {
  const html = shell(h1('Introduction request') + para('Hello ' + esc(i.pro) + ', ' + esc(i.who) + ' of ' + esc(i.org) + ' found you in the {{PRODUCT}} fund services directory and would like to talk.') +
    `<div style="border-left:3px solid ${BRAND.blue};padding:8px 14px;margin:0 0 16px;color:${BRAND.ink};white-space:pre-wrap;font-size:14px;line-height:1.6;">${esc(i.message)}</div>` +
    para('Reply to ' + esc(i.who) + ' directly at <a href="mailto:' + esc(i.whoEmail) + '" style="color:' + BRAND.blue + ';">' + esc(i.whoEmail) + '</a>.') +
    `<p style="font-size:12.5px;color:${BRAND.inkMute};margin:0;">{{PRODUCT}} only makes the introduction; any engagement is between you and ${esc(i.org)}.</p>`, 'Introduction request from ' + i.who)
  await sendEmail({ to: i.proEmail, subject: 'Introduction request from ' + i.who + ' (' + i.org + ')', text: i.who + ' of ' + i.org + ' (' + i.whoEmail + ') would like to talk:\n\n' + i.message, html })
  const copy = shell(h1('Your introduction was sent') + para('We have sent your note to ' + esc(i.pro) + (i.firm ? ' at ' + esc(i.firm) : '') + ', with your email address so they can reply to you directly.') +
    `<div style="border-left:3px solid ${BRAND.blue};padding:8px 14px;margin:0 0 16px;color:${BRAND.ink};white-space:pre-wrap;font-size:14px;line-height:1.6;">${esc(i.message)}</div>` +
    `<p style="font-size:12.5px;color:${BRAND.inkMute};margin:0;">Professionals in the directory are independent. {{PRODUCT}} does not provide legal, regulatory, tax or fund administration services.</p>`, 'Introduction sent')
  await sendEmail({ to: i.whoEmail, subject: 'Your introduction to ' + i.pro + ' was sent', text: 'We sent your note to ' + i.pro + '. They will reply to you directly.\n\n' + i.message, html: copy })
}

// Client Services invoice: amount due, line items, pay online and bank transfer details.
export async function sendClientInvoiceEmail(inv: { number: string; currency: string; amount: string; due_date: string; lines: { description: string; quantity: number; amount: number }[]; bill_to: { name: string; email: string }; issuer: { issuer: string; note_top?: string; bank?: Record<string, string> } }, link: string, online: boolean): Promise<void> {
  const money = (v: number | string) => new Intl.NumberFormat('en-US', { style: 'currency', currency: inv.currency }).format(Number(v))
  const day = new Date(inv.due_date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  const rows = inv.lines.map((l) => `<tr><td style="padding:8px 0;border-bottom:1px solid ${BRAND.rule};font-size:14px;">${esc(l.description)}${l.quantity !== 1 ? ' × ' + l.quantity : ''}</td><td style="padding:8px 0;border-bottom:1px solid ${BRAND.rule};text-align:right;font-size:14px;">${money(l.amount)}</td></tr>`).join('')
  const bank = Object.entries(inv.issuer.bank ?? {}).filter(([, v]) => v)
  const html = shell(`<p style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${BRAND.inkMute};margin:0 0 8px;">Invoice ${esc(inv.number)} · ${esc(inv.issuer.issuer)}</p>` +
    h1(money(inv.amount) + ' ' + inv.currency + ' due ' + day) + (inv.issuer.note_top ? para(esc(inv.issuer.note_top)) : '') +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 6px;">${rows}<tr><td style="padding:10px 0;font-weight:600;">Amount due</td><td style="padding:10px 0;text-align:right;font-weight:600;">${money(inv.amount)} ${inv.currency}</td></tr></table>` +
    button(online ? 'View and pay online →' : 'View invoice →', link) +
    (bank.length ? `<p style="font-size:13px;color:${BRAND.inkSoft};line-height:1.7;margin:0 0 6px;"><strong>Or pay by bank transfer</strong><br>${bank.map(([k, v]) => esc(k) + ': ' + esc(v)).join('<br>')}<br>Reference: ${esc(inv.number)}</p>` : ''),
    'Invoice ' + inv.number + ': ' + money(inv.amount))
  const text = 'Invoice ' + inv.number + ' from ' + inv.issuer.issuer + '\n' + money(inv.amount) + ' ' + inv.currency + ' due ' + day + '\n\n' + inv.lines.map((l) => '- ' + l.description + ': ' + money(l.amount)).join('\n') + '\n\nView' + (online ? ' and pay' : '') + ': ' + link + (bank.length ? '\n\nBank transfer:\n' + bank.map(([k, v]) => k + ': ' + v).join('\n') + '\nReference: ' + inv.number : '')
  await sendEmail({ to: inv.bill_to.email, subject: 'Invoice ' + inv.number + ' from ' + inv.issuer.issuer + ': ' + money(inv.amount) + ' due ' + day, text, html })
}
export async function sendClientReceiptEmail(inv: { number: string; currency: string; amount: string; bill_to: { name: string; email: string }; issuer: { issuer: string } }): Promise<void> {
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: inv.currency }).format(Number(inv.amount))
  const html = shell(h1('Payment received') + para('Thank you. ' + esc(inv.issuer.issuer) + ' has received ' + money + ' for invoice ' + esc(inv.number) + '.'), 'Payment received for ' + inv.number)
  await sendEmail({ to: inv.bill_to.email, subject: 'Payment received: invoice ' + inv.number, text: 'Thank you. We have received ' + money + ' for invoice ' + inv.number + '.', html })
}

// Tax filing information request to a client (no login).
export async function sendInfoRequestEmail(to: string, client: string, company: string, year: number, link: string): Promise<void> {
  const html = shell(`<p style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${BRAND.inkMute};margin:0 0 8px;">${esc(company)} · ${year} tax filing</p>` +
    h1('Your ' + year + ' tax filing information') +
    para('Hello ' + esc(client) + ', to prepare ' + esc(company) + '\'s ' + year + ' filings we need some details and documents: company details, shareholders, financial statements, bank accounts and a few questions about related-party payments.') +
    para('It takes about 15 minutes. No account or password is needed: your answers save as you go, and you can come back to the same link.') +
    button('Open the form →', link) + `<p style="font-size:12.5px;color:${BRAND.inkMute};margin:0;">The link is personal to you and expires in 120 days. Reply to this email if you have questions.</p>`, year + ' tax filing information')
  await sendEmail({ to, subject: company + ': information needed for your ' + year + ' tax filing', text: 'Please complete your ' + year + ' tax filing information for ' + company + ': ' + link, html })
}

// Client messages.
export async function sendPortalMessageEmail(to: string, client: string, body: string, link: string | null, category?: string): Promise<void> {
  const tag = category && category !== 'General' ? category : ''
  const html = shell((tag ? `<p style="margin:0 0 8px;"><span style="display:inline-block;font-size:12px;font-weight:600;padding:3px 10px;background:#fff6e6;color:#a5650b;">${esc(tag)}</span></p>` : '') + h1(tag ? esc(tag) + ' from {{FIRM}}' : 'A message from {{FIRM}}') + `<div style="border-left:3px solid ${BRAND.blue};padding:8px 14px 0;margin:0 0 16px;">${jobBody(body)}</div>` +
    (link ? button('Reply in your portal →', link) : para('You can reply to this email.')), 'A message from {{FIRM}}')
  await sendEmail({ to, subject: (tag ? tag + ': ' : '') + 'A message from {{FIRM}}' + (client ? ' for ' + client : ''), text: mdPlain(body) + (link ? '\n\nReply in your portal: ' + link : ''), html })
}
export async function sendPortalMessageAlert(client: string, who: string, body: string, link: string): Promise<void> {
  const to = await orgNotifyEmails()
  const html = shell(h1(esc(who) + ' (' + esc(client) + ') sent a message') + `<div style="border-left:3px solid ${BRAND.blue};padding:8px 14px 0;margin:0 0 16px;">${jobBody(body)}</div>` + button('Open the client →', link), 'Client message')
  for (const addr of to) await sendEmail({ to: addr, subject: 'Message from ' + who + ' (' + client + ')', text: mdPlain(body) + '\n\n' + link, html })
}

// A pipeline meeting is coming up.
export async function sendMeetingReminder(to: string, title: string, investor: string | null, startsAt: string, location: string | null, link: string): Promise<void> {
  const when = new Date(startsAt).toUTCString().replace(':00 GMT', ' UTC')
  const html = shell(h1('Coming up: ' + esc(title)) + para((investor ? 'With <b>' + esc(investor) + '</b>. ' : '') + 'Starts ' + esc(when) + '.' + (location ? '<br>' + esc(location) : '')) + button('Open the pipeline →', link), 'Meeting reminder')
  await sendEmail({ to, subject: 'Reminder: ' + title, text: title + (investor ? ' with ' + investor : '') + ' starts ' + when + (location ? '\n' + location : '') + '\n' + link, html })
}

// Someone opened a shared financials link.
export async function sendShareViewedEmail(to: string, title: string, link: string): Promise<void> {
  const html = shell(h1('Your shared financials were viewed') + para('Someone just opened <b>' + esc(title) + '</b>.') + button('See your share links →', link) +
    `<p style="font-size:12.5px;color:${BRAND.inkMute};margin:0;">You hear about views at most once an hour per link.</p>`, 'Shared financials viewed')
  await sendEmail({ to, subject: 'Viewed: ' + title, text: 'Someone opened your shared financials "' + title + '". ' + link, html })
}

// An investor update: a short preview and the personal link to read it.
export async function sendInvestorUpdateEmail(to: string, name: string, company: string, title: string, body: string, link: string): Promise<void> {
  const preview = body.replace(/[#*_>`-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 320)
  const html = shell(`<p style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${BRAND.inkMute};margin:0 0 8px;">${esc(company)} · Investor update</p>` + h1(esc(title)) +
    para('Hi ' + esc(name.split(' ')[0] ?? name) + ',') + para(esc(preview) + (body.length > 320 ? '…' : '')) + button('Read the full update →', link), title)
  await sendEmail({ to, subject: title, text: 'Hi ' + name + ',\n\n' + preview + '\n\nRead the full update: ' + link, html })
}

// Wallet and billing notices (low balance, charge failed, plan moved to Free, service paused, transfer to confirm).
export async function sendWalletNotice(to: string, subject: string, heading: string, body: string, cta: string, link: string): Promise<void> {
  const html = shell(h1(esc(heading)) + para(esc(body)) + button(cta, link), heading)
  await sendEmail({ to, subject, text: heading + '\n\n' + body + '\n\n' + cta + ': ' + link, html })
}

// A reply from the Finvry support desk: Finvry-branded, threaded (In-Reply-To), replies come back to support@finvry.com.
export async function sendSupportReply(to: string, subject: string, bodyHtml: string, bodyText: string, inReplyTo: string | null, references: string | null): Promise<void> {
  const support = (useRuntimeConfig() as unknown as { supportInbox?: string }).supportInbox || 'support@finvry.com'
  const headers: Record<string, string> = {}
  if (inReplyTo) { headers['In-Reply-To'] = inReplyTo; headers.References = [references, inReplyTo].filter(Boolean).join(' ') }
  await sendEmail({ to, subject, text: bodyText, html: shell(bodyHtml, bodyText.slice(0, 120)), fromName: (businessName() + ' Support'), replyTo: support, headers, brand: 'finvry' })
}

// A linked portfolio company sent an investor update on Finvry (to the Aidi OS team holding it).
export async function sendPortfolioUpdateNotice(to: string, company: string, title: string, link: string): Promise<void> {
  const html = shell(h1(esc(company) + ' sent an investor update') + para('<b>' + esc(title) + '</b>. Import its figures and notes into the portfolio in one click.') + button('Review and import →', link), company + ' sent an investor update')
  await sendEmail({ to, subject: company + ' sent an investor update: ' + title, text: company + ' sent "' + title + '". Review and import its figures: ' + link, html, brand: 'aidi' })
}

// Notice of intent to resign as registered agent (PDF attached).
export async function sendRaNoticeEmail(input: { to: string; company: string; agent: string; amount: string; due: string; payBy: string; link: string; portal: boolean; file: { filename: string; content: Uint8Array } }): Promise<void> {
  const head = 'Notice of intent to resign as registered agent'
  const html = shell(`<p style="margin:0 0 8px;"><span style="display:inline-block;font-size:12px;font-weight:600;padding:3px 10px;background:#fdecef;color:#b4234a;">Legal notice</span></p>` + h1(esc(head)) +
    para('Payment of <b>' + esc(input.amount) + '</b> for the Registered Agent service for <b>' + esc(input.company) + '</b> was due on ' + esc(input.due) + ' and remains unpaid.') +
    para('This is a formal notice that ' + esc(input.agent) + ', the registered agent for ' + esc(input.company) + ', intends to resign as registered agent. Without a registered agent, the status and/or standing of ' + esc(input.company) + ' may be adversely affected.') +
    para('<b>Please pay by ' + esc(input.payBy) + '.</b> The notice is attached. If you have recently submitted payment, please disregard this notice.') + button(input.portal ? ('Open in ' + businessName() + ' →') : 'Pay now →', input.link), head)
  await sendEmail({ to: input.to, subject: 'Legal notice: ' + head + ' — ' + input.company, brand: 'finvry', text: head + '\n\nPayment of ' + input.amount + ' for the Registered Agent service for ' + input.company + ' was due on ' + input.due + ' and remains unpaid. This is a formal notice that ' + input.agent + ', the registered agent for ' + input.company + ', intends to resign as registered agent. Please pay by ' + input.payBy + '. The notice is attached. If you have recently submitted payment, please disregard this notice.\n\n' + input.link, html, attachments: [input.file] })
}

// A signed agreement: a copy (PDF attached) to the signer, and to the services team.
export async function sendAgreementCopy(input: { to: string; title: string; who: string; company: string; files: { filename: string; content: Uint8Array }[]; link?: string; team: boolean }): Promise<void> {
  const head = input.team ? input.who + ' (' + input.company + ') signed the ' + input.title : 'Your signed ' + input.title
  const body = input.team ? (input.files.length > 1 ? 'Signed copies are' : 'A signed copy is') + ' attached and saved with the client\'s records.' : 'Thank you, ' + input.who + '. ' + (input.files.length > 1 ? 'Signed copies are' : 'A signed copy is') + (' attached for your records, and saved in your ' + businessName() + ' account.')
  const html = shell(h1(esc(head)) + para(esc(body)) + (input.link ? button(input.team ? ('Open in ' + businessName() + ' →') : ('View in ' + businessName() + ' →'), input.link) : ''), head)
  await sendEmail({ to: input.to, subject: head, text: head + '\n\n' + body + (input.link ? '\n\n' + input.link : ''), html, brand: 'finvry', attachments: input.files })
}

// Ask a client to sign an agreement for one of their jobs.
export async function sendAgreementRequest(input: { to: string; contact: string; title: string; jobTitle: string; effective: string; link: string }): Promise<void> {
  const head = 'Please sign: ' + input.title
  const html = shell(h1(esc(head)) + para('Hi ' + esc(input.contact || 'there') + ', please review and sign the ' + esc(input.title) + ' for <b>' + esc(input.jobTitle) + '</b>, effective ' + esc(input.effective) + '. It takes a minute: type, draw or upload your signature. You will get a signed copy by email.') + button('Review and sign →', input.link), head)
  await sendEmail({ to: input.to, subject: head + ' — ' + input.jobTitle, text: head + '\n\n' + input.jobTitle + ', effective ' + input.effective + '\n\n' + input.link, html, brand: 'finvry' })
}

// A document to sign (SAFE, option grant, share purchase, board consent).
export async function sendSignRequestEmail(to: string, name: string, company: string, title: string, link: string, from: string, reminder = false): Promise<void> {
  const html = shell(`<p style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${BRAND.inkMute};margin:0 0 8px;">${esc(company)} · ${reminder ? 'Reminder' : 'Signature requested'}</p>` + h1(esc(title)) +
    para('Hi ' + esc(name.split(' ')[0] ?? name) + ', ' + esc(from) + ' has asked you to review and sign <b>' + esc(title) + '</b>. It takes a minute: read it, then type or draw your signature.') + button('Review and sign →', link) +
    `<p style="font-size:12.5px;color:${BRAND.inkMute};margin:0;">You will get the signed copy by email once everyone has signed.</p>`, 'Please sign: ' + title)
  await sendEmail({ to, subject: (reminder ? 'Reminder: please sign ' : 'Please sign: ') + title, text: 'Hi ' + name + ',\n\n' + from + ' has asked you to sign "' + title + '" for ' + company + '.\n\nReview and sign: ' + link, html, brand: 'finvry' })
}
export async function sendSignedCopyEmail(to: string, company: string, title: string, pdf: Uint8Array): Promise<void> {
  const html = shell(h1('Signed: ' + esc(title)) + para('Everyone has signed <b>' + esc(title) + '</b> for ' + esc(company) + '. The signed copy, with its signature certificate, is attached.'), 'Signed: ' + title)
  await sendEmail({ to, subject: 'Signed: ' + title, text: 'Everyone has signed "' + title + '" for ' + company + '. The signed copy is attached.', html, brand: 'finvry', attachments: [{ filename: title.replace(/[^A-Za-z0-9 ._()-]/g, '').slice(0, 120) + '.pdf', content: pdf }] })
}

// Finvry access (invite-only sign-up): the request received, the invitation, and (if the team sends it) a not-right-now.
export async function sendAccessReceived(to: string, name: string): Promise<void> {
  const first = esc(name.split(' ')[0] ?? name)
  const html = shell(h1('Thanks, ' + first) + para(('We have your request to join ' + businessName() + '. We open new accounts in small groups so every company gets set up properly, and we will email you as soon as yours is ready.')) +
    para('You do not need to do anything else for now.'), 'We have your request')
  await sendEmail({ brand: 'finvry', to, subject: ('We have your request to join ' + businessName()), text: 'Thanks, ' + first + ('. We have your request to join ' + businessName() + '. We open new accounts in small groups and will email you as soon as yours is ready.'), html })
}
export async function sendAccessInvite(to: string, name: string, link: string, days: number, demoUrl: string | null): Promise<void> {
  const first = esc(name.split(' ')[0] ?? name)
  const html = shell(h1(('Your ' + businessName() + ' account is ready, ') + first) + para('Create your account with the link below; your details are filled in. Every plan starts with a 14-day free trial.') +
    button('Create your account →', link) + para('The link works once and is valid for ' + days + ' days.') +
    (demoUrl ? divider() + para('You asked for a walkthrough. <a href="' + esc(demoUrl) + '" style="color:' + BRAND.blue + ';">Book a time that suits you</a>.') : ''), ('Your ' + businessName() + ' account is ready'))
  await sendEmail({ brand: 'finvry', to, subject: ('Your ' + businessName() + ' account is ready'), text: ('Your ' + businessName() + ' account is ready, ') + first + '. Create it here (valid for ' + days + ' days, works once): ' + link + (demoUrl ? '\nBook a walkthrough: ' + demoUrl : ''), html })
}
export async function sendAccessDeclined(to: string, name: string): Promise<void> {
  const first = esc(name.split(' ')[0] ?? name)
  const html = shell(h1('Thank you, ' + first) + para(('We are opening ' + businessName() + ' to a small number of companies at a time and cannot offer you an account just now. We will keep your request and get in touch when we can.')), ('About your ' + businessName() + ' request'))
  await sendEmail({ brand: 'finvry', to, subject: ('About your ' + businessName() + ' request'), text: 'Thank you, ' + first + ('. We cannot offer you a ' + businessName() + ' account just now; we will keep your request and get in touch when we can.'), html })
}

// A large export is ready: a link to download it (sign-in needed; it expires).
export async function sendExportEmail(to: string, what: string, link: string, days: number): Promise<void> {
  const text = 'Your export is ready: ' + what + '.\n\nDownload it: ' + link + '\n\nThe link works for ' + days + ' days, for you only (sign in to download).'
  const html = shell(h1('Your export is ready') + para(esc(what) + '.') + button('Download →', link) + divider() +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">The link works for ${days} days and only for you: you will be asked to sign in.</p>`, 'Your export is ready')
  await sendEmail({ to, subject: 'Your {{PRODUCT}} export is ready', text, html })
}

// A one-time code to approve a trade or a policy change (for people without an authenticator app).
export async function sendApprovalCode(to: string, code: string, what: string): Promise<void> {
  const text = 'Your code to approve ' + what + ' in {{PRODUCT}}: ' + code + '\n\nIt expires in 10 minutes. If you did not ask for it, tell your admin.'
  const html = shell(
    h1('Approve in {{PRODUCT}}') +
    para('Enter this code to approve ' + what + '. It expires in 10 minutes.') +
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 6px;"><tr><td style="background:${BRAND.soft};border:1px solid ${BRAND.rule};padding:16px 26px;">` +
    `<span style="font-family:'SF Mono',Menlo,Consolas,monospace;font-size:32px;letter-spacing:0.32em;font-weight:600;color:${BRAND.navy};">${code}</span></td></tr></table>` +
    divider() +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">If you didn't ask for this code, tell your admin.</p>`,
    'Your approval code is ' + code)
  await sendEmail({ to, subject: 'Your {{PRODUCT}} approval code', text, html })
}

// Aidi Wealth onboarding: the link to start (an adviser's invite or a website request), "we're reviewing", "your
// dashboard is open" and a kind no. Sign-in stays passwordless: the link opens the sign-in page with their email.
export async function sendWealthStart(to: string, name: string, invitedBy: string | null): Promise<void> {
  const first = esc(name.split(' ')[0] ?? name), link = clientUrl() + '/login?email=' + encodeURIComponent(to)
  const html = shell(
    h1(invitedBy ? esc(invitedBy) + ' invited you to Aidi' : 'Welcome to Aidi, ' + first) +
    para('Hi ' + first + ', we\'ll set up your financial plan' + ' and your account together in a short conversation, about 8 minutes. No long forms: just answer as you would to your adviser, and you can stop and pick up where you left off.') +
    para('The link opens the sign-in page with this email address. We\'ll send you a one-time code; there is no password.') +
    button('Start the conversation →', link) + divider() +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">If you were not expecting this, you can ignore this email.</p>`,
    'Set up your Aidi account')
  await sendEmail({ to, subject: invitedBy ? invitedBy + ' invited you to Aidi' : 'Set up your Aidi account', text: 'Hi ' + first + ', set up your Aidi financial plan and account in a short conversation (about 8 minutes): ' + link + ' — sign in with this email address; we will send you a one-time code.', html })
}
export async function sendWealthReviewing(to: string, first: string): Promise<void> {
  const html = shell(h1('Thanks, ' + esc(first)) + para('We have your answers. An adviser will look them over, usually within one working day, and we\'ll email you as soon as your dashboard opens.') + para('You can still change your answers until then by signing in.'), 'We\'re reviewing your answers')
  await sendEmail({ to, subject: 'We\'re reviewing your Aidi answers', text: 'Thanks, ' + first + '. An adviser will look over your answers, usually within one working day, and we will email you as soon as your dashboard opens.', html })
}
export async function sendWealthOpen(to: string, first: string): Promise<void> {
  const link = clientUrl() + '/login?email=' + encodeURIComponent(to)
  const html = shell(h1('Your dashboard is open') + para('Hi ' + esc(first) + ', your Aidi account is approved. Your financial plan is ready to see, and your account details are on your dashboard.') + button('Go to my dashboard →', link), 'Your Aidi dashboard is open')
  await sendEmail({ to, subject: 'Your Aidi dashboard is open', text: 'Hi ' + first + ', your Aidi account is approved. Sign in at ' + link + ' to see your plan and dashboard.', html })
}
export async function sendWealthDecline(to: string, first: string, note: string): Promise<void> {
  const html = shell(h1('Thank you, ' + esc(first)) + para('Thank you for your interest in Aidi. After looking at your answers, we don\'t think we\'re the right fit for you just now.') + (note ? para(esc(note)) : '') + para('We have deleted the identity details you gave us. If your situation changes, you are welcome to ask again.'), 'About your Aidi request')
  await sendEmail({ to, subject: 'About your Aidi request', text: 'Thank you for your interest in Aidi. After looking at your answers, we don\'t think we\'re the right fit for you just now.' + (note ? ' ' + note : '') + ' We have deleted the identity details you gave us.', html })
}
export async function sendWealthIdentity(to: string, first: string, what: string): Promise<void> {
  const link = clientUrl() + '/login?email=' + encodeURIComponent(to)
  const html = shell(h1('Your identity check') + para('Hi ' + esc(first) + ', ' + esc(what)) + button('Open my portal →', link) + divider() + `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">We check who you are once, as the law requires. Your documents are encrypted and seen only by our compliance team.</p>`, 'Your Aidi identity check')
  await sendEmail({ to, subject: 'Aidi: your identity check', text: 'Hi ' + first + ', ' + what + ' Sign in: ' + link, html })
}
// Tasks: someone gave you a task.
export async function sendTaskAssigned(to: string, first: string, by: string, t: { id: string; title: string; due: string | null; notes: string | null }): Promise<void> {
  const link = '{{APP_URL}}/tasks?id=' + t.id
  const due = t.due ? new Date(t.due + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : null
  const html = shell(h1('A task for you') + para('Hi ' + esc(first) + ', ' + esc(by) + ' gave you a task' + (due ? ', due ' + esc(due) : '') + ':') + para('<b style="color:' + BRAND.ink + ';">' + esc(t.title) + '</b>' + (t.notes ? '<br>' + esc(t.notes.slice(0, 400)) : '')) + button('Open the task →', link), t.title)
  await sendEmail({ to, subject: 'Task: ' + t.title, text: by + ' gave you a task' + (due ? ', due ' + due : '') + ': ' + t.title + '\n' + link, html, brand: 'aidi' })
}

// Tasks: one of yours is due today (or was due yesterday and is still open).
export async function sendTaskDue(to: string, first: string, t: { id: string; title: string; due: string; late: boolean; notes: string | null }): Promise<void> {
  const link = '{{APP_URL}}/tasks?id=' + t.id
  const when = t.late ? 'was due yesterday' : 'is due today'
  const html = shell(h1(t.late ? 'A task is overdue' : 'A task is due today') + para('Hi ' + esc(first) + ', this task ' + when + ':') + para('<b style="color:' + BRAND.ink + ';">' + esc(t.title) + '</b>' + (t.notes ? '<br>' + esc(t.notes.slice(0, 400)) : '')) + button('Open the task →', link), t.title)
  await sendEmail({ to, subject: (t.late ? 'Overdue: ' : 'Due today: ') + t.title, text: 'Hi ' + first + ', this task ' + when + ': ' + t.title + '\n' + link, html, brand: 'aidi' })
}
// A wallet statement for a longer period (more than 31 days), built in the background and sent as a CSV.
export async function sendWalletStatement(input: { to: string; company: string; from: string; till: string; file: { filename: string; content: Uint8Array } }): Promise<void> {
  const head = ('Your ' + businessName() + ' wallet statement')
  const body = 'Attached is the wallet statement for ' + input.company + ', ' + input.from + ' to ' + input.till + ' (CSV, opens in Excel, Numbers or Google Sheets).'
  await sendEmail({ to: input.to, subject: head + ' · ' + input.from + ' to ' + input.till, text: head + '\n\n' + body, html: shell(h1(esc(head)) + para(esc(body)), body), brand: 'finvry', attachments: [input.file] })
}

// Invite-only parts of an investor page: the one-time code, the invitation, and a visitor asking to be let in.
export async function sendPageCode(to: string, company: string, code: string, what = 'investor documents'): Promise<void> {
  const text = 'Your code to open ' + company + "'s " + what + ': ' + code + '\n\nIt expires in 10 minutes. If you did not ask for it, you can ignore this email.'
  const html = shell(h1('Your code for ' + esc(company)) + para('Enter this code to open ' + esc(company) + "'s " + esc(what) + '. It expires in 10 minutes.') +
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 6px;"><tr><td style="background:${BRAND.soft};border:1px solid ${BRAND.rule};padding:16px 26px;">` +
    `<span style="font-family:'SF Mono',Menlo,Consolas,monospace;font-size:32px;letter-spacing:0.32em;font-weight:600;color:${BRAND.navy};">${code}</span></td></tr></table>` + divider() +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">If you didn't ask for this code, you can ignore this email.</p>`, 'Your code is ' + code)
  await sendEmail({ to, subject: 'Your code for ' + company, text, html })
}
export async function sendPageInvite(to: string, company: string, link: string): Promise<void> {
  const text = company + ' invited you to see its investor documents, including the data room.\n\nOpen them: ' + link + '\n\nUse this email address; we will send you a one-time code to confirm it.'
  const html = shell(h1(esc(company) + ' invited you') + para(esc(company) + ' has shared its investor documents with you, including the data room.') + button('Open the investor page →', link) + divider() +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">Use this email address (${esc(to)}). We'll send you a one-time code to confirm it.</p>`, company + ' shared its investor documents with you')
  await sendEmail({ to, subject: company + ' invited you to its data room', text, html })
}
// A company shared an invite-only board with this person.
export async function sendBoardInvite(to: string, company: string, board: string, link: string): Promise<void> {
  const text = company + ' shared its ' + board + ' board with you: its figures, kept up to date.\n\nOpen it: ' + link + '\n\nUse this email address; we will send you a one-time code to confirm it.'
  const html = shell(h1(esc(company) + ' shared a board with you') + para(esc(company) + ' shared its <b>' + esc(board) + '</b> board with you. It stays up to date as new figures come in.') + button('Open the board →', link) + divider() +
    `<p style="color:${BRAND.inkMute};font-size:12.5px;line-height:1.5;margin:0;">Use this email address (${esc(to)}). We'll send you a one-time code to confirm it.</p>`, company + ' shared its ' + board + ' board with you')
  await sendEmail({ to, subject: company + ' shared its ' + board + ' board with you', text, html })
}
export async function sendPageAccessRequest(to: string, who: { email: string; name: string | null; company: string | null; note: string | null }, link: string): Promise<void> {
  const label = (who.name ? who.name + ' (' + who.email + ')' : who.email) + (who.company ? ', ' + who.company : '')
  const text = label + ' asked to see your data room.' + (who.note ? '\n\n"' + who.note + '"' : '') + '\n\nApprove or decline: ' + link
  const html = shell(h1('Someone asked to see your data room') + para('<b>' + esc(label) + '</b> asked for access.') + (who.note ? para('“' + esc(who.note) + '”') : '') + button('Approve or decline →', link), 'Data room access request')
  await sendEmail({ to, subject: 'Data room request: ' + (who.name || who.email), text, html })
}
